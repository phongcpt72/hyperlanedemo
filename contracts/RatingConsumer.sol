// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/access/Ownable.sol";
import "./interfaces/IMailbox.sol";
import "./libraries/TypeCasts.sol";

/**
 * @title RatingConsumer
 * @notice Receives rating updates via Hyperlane Mailbox and stores borrower ratings.
 * @dev Security decisions (brief):
 *      - Only callable by `mailbox` (msg.sender guard) to prevent direct spoofed calls.
 *      - Verifies `_origin` equals the configured Ethereum domain and `_sender` equals authorized RatingSender.
 *      - Replay protected via deterministic messageId: keccak256(origin, sender, payload).
 *      - Stale data rejected via `maxRatingAge` (timestamp-based).
 *
 * Deployment assumptions (PoC):
 *      - `mailbox` points to Hyperlane Mailbox on Arbitrum in production; MockMailbox used in tests.
 *      - `authorizedSender` must be set to the RatingSender deployed on Ethereum.
 */
contract RatingConsumer is Ownable {
    using TypeCasts for address;
    using TypeCasts for bytes32;

    /// @notice Hyperlane Mailbox contract address
    IMailbox public immutable mailbox;

    /// @notice Ethereum domain ID (1 for Ethereum mainnet)
    uint32 public immutable ethereumDomain;

    /// @notice Authorized sender contract on Ethereum
    address public authorizedSender;

    /// @notice Maximum age of rating data in seconds (default: 30 days)
    uint256 public maxRatingAge;

    /// @notice Struct to store rating information
    struct Rating {
        uint8 score; // 0-100
        uint256 timestamp;
        uint256 blockNumber;
        bytes32 messageId;
    }

    /// @notice Mapping of borrower address to their rating
    mapping(address => Rating) public borrowerRatings;

    /// @notice Mapping to track processed message IDs (replay protection)
    mapping(bytes32 => bool) public processedMessages;

    /// @notice LTV thresholds based on rating
    uint256 public constant HIGH_RATING_LTV = 75; // Rating 80+
    uint256 public constant MEDIUM_RATING_LTV = 60; // Rating 50-79
    uint256 public constant LOW_RATING_LTV = 40; // Rating <50
    uint256 public constant DEFAULT_LTV = 40; // No rating or invalid rating

    /**
     * @notice Emitted when a rating is received and stored
     * @param borrower The borrower address
     * @param score The rating score (0-100)
     * @param messageId The Hyperlane message ID
     * @param sourceDomain The source chain domain ID
     */
    event RatingReceived(
        address indexed borrower,
        uint8 indexed score,
        bytes32 indexed messageId,
        uint32 sourceDomain
    );

    /**
     * @notice Emitted when authorized sender is updated
     * @param oldSender The previous authorized sender
     * @param newSender The new authorized sender
     */
    event AuthorizedSenderUpdated(address indexed oldSender, address indexed newSender);

    /**
     * @notice Emitted when max rating age is updated
     * @param oldAge The previous max age
     * @param newAge The new max age
     */
    event MaxRatingAgeUpdated(uint256 oldAge, uint256 newAge);

    /**
     * @notice Custom error for unauthorized sender
     * @param sender The unauthorized sender address
     */
    error UnauthorizedSender(address sender);

    /**
     * @notice Custom error for message replay
     * @param messageId The replayed message ID
     */
    error MessageAlreadyProcessed(bytes32 messageId);

    /**
     * @notice Custom error for stale rating data
     * @param age The age of the rating data
     * @param maxAge The maximum allowed age
     */
    error StaleRatingData(uint256 age, uint256 maxAge);

    /**
     * @notice Custom error for invalid rating score
     * @param score The invalid score
     */
    error InvalidRatingScore(uint8 score);

    /**
     * @notice Custom error for invalid origin domain
     * @param domain The invalid domain
     */
    error InvalidOriginDomain(uint32 domain);

    /**
     * @param _mailbox The Hyperlane Mailbox contract address
     * @param _ethereumDomain The Ethereum domain ID (1 for mainnet)
     * @param _authorizedSender The authorized RatingSender contract address on Ethereum
     * @param _owner The owner address
     * @param _maxRatingAge Maximum age of rating data in seconds (default: 30 days)
     */
    constructor(
        address _mailbox,
        uint32 _ethereumDomain,
        address _authorizedSender,
        address _owner,
        uint256 _maxRatingAge
    ) Ownable(_owner) {
        if (_mailbox == address(0)) revert UnauthorizedSender(address(0));
        if (_authorizedSender == address(0)) revert UnauthorizedSender(address(0));
        if (_ethereumDomain == 0) revert InvalidOriginDomain(_ethereumDomain);

        mailbox = IMailbox(_mailbox);
        ethereumDomain = _ethereumDomain;
        authorizedSender = _authorizedSender;
        maxRatingAge = _maxRatingAge == 0 ? 30 days : _maxRatingAge;
    }

    /**
     * @notice Handle incoming interchain message from Hyperlane
     * @dev This function is called by Hyperlane Mailbox when a message is received
     * @param _origin The source chain domain ID
     * @param _sender The sender address on source chain (left-padded to bytes32)
     * @param _message The message body containing rating data
     */
    function handle(
        uint32 _origin,
        bytes32 _sender,
        bytes calldata _message
    ) external {
        // Only mailbox can call this function
        require(msg.sender == address(mailbox), "Only mailbox can call");

        // Verify origin domain
        if (_origin != ethereumDomain) {
            revert InvalidOriginDomain(_origin);
        }

        // Convert sender bytes32 to address
        address senderAddress = TypeCasts.bytes32ToAddress(_sender);

        // Verify sender is authorized
        if (senderAddress != authorizedSender) {
            revert UnauthorizedSender(senderAddress);
        }

        // Generate deterministic message ID for replay protection (idempotent over repeats)
        bytes32 messageId = keccak256(
            abi.encodePacked(_origin, _sender, _message)
        );

        // Check for replay
        if (processedMessages[messageId]) {
            revert MessageAlreadyProcessed(messageId);
        }

        // Decode rating data
        (address borrower, uint8 score, uint256 timestamp) = abi.decode(
            _message,
            (address, uint8, uint256)
        );

        // Validate rating score
        if (score > 100) {
            revert InvalidRatingScore(score);
        }

        // Check for stale data
        if (block.timestamp > timestamp) {
            uint256 age = block.timestamp - timestamp;
            if (age > maxRatingAge) {
                revert StaleRatingData(age, maxRatingAge);
            }
        }

        // Mark message as processed
        processedMessages[messageId] = true;

        // Store rating
        borrowerRatings[borrower] = Rating({
            score: score,
            timestamp: timestamp,
            blockNumber: block.number,
            messageId: messageId
        });

        // Emit event
        emit RatingReceived(borrower, score, messageId, _origin);
    }

    /**
     * @notice Get the Loan-to-Value (LTV) ratio for a borrower based on their rating
     * @param borrower The borrower address
     * @return ltv The LTV percentage (0-100)
     */
    function getBorrowerLTV(address borrower) external view returns (uint256 ltv) {
        Rating memory rating = borrowerRatings[borrower];

        // If no rating exists, return default conservative LTV
        if (rating.score == 0 && rating.timestamp == 0) {
            return DEFAULT_LTV;
        }

        // Check if rating is stale
        if (block.timestamp > rating.timestamp) {
            uint256 age = block.timestamp - rating.timestamp;
            if (age > maxRatingAge) {
                return DEFAULT_LTV; // Return conservative LTV for stale data
            }
        }

        // Return LTV based on rating score
        if (rating.score >= 80) {
            return HIGH_RATING_LTV; // 75%
        } else if (rating.score >= 50) {
            return MEDIUM_RATING_LTV; // 60%
        } else {
            return LOW_RATING_LTV; // 40%
        }
    }

    /**
     * @notice Get borrower rating information
     * @param borrower The borrower address
     * @return score The rating score (0-100)
     * @return timestamp The timestamp when rating was received
     * @return blockNumber The block number when rating was received
     * @return messageId The Hyperlane message ID
     */
    function getBorrowerRating(
        address borrower
    ) external view returns (uint8 score, uint256 timestamp, uint256 blockNumber, bytes32 messageId) {
        Rating memory rating = borrowerRatings[borrower];
        return (rating.score, rating.timestamp, rating.blockNumber, rating.messageId);
    }

    /**
     * @notice Check if a message has been processed (replay protection)
     * @param messageId The message ID to check
     * @return True if message has been processed
     */
    function isMessageProcessed(bytes32 messageId) external view returns (bool) {
        return processedMessages[messageId];
    }

    /**
     * @notice Update authorized sender address
     * @param _newSender The new authorized sender address
     */
    function setAuthorizedSender(address _newSender) external onlyOwner {
        if (_newSender == address(0)) revert UnauthorizedSender(address(0));
        address oldSender = authorizedSender;
        authorizedSender = _newSender;
        emit AuthorizedSenderUpdated(oldSender, _newSender);
    }

    /**
     * @notice Update maximum rating age
     * @param _newMaxAge The new maximum age in seconds
     */
    function setMaxRatingAge(uint256 _newMaxAge) external onlyOwner {
        uint256 oldAge = maxRatingAge;
        maxRatingAge = _newMaxAge;
        emit MaxRatingAgeUpdated(oldAge, _newMaxAge);
    }
}

