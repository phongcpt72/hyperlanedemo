// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/access/AccessControl.sol";
import "./interfaces/IMailbox.sol";
import "./libraries/TypeCasts.sol";

/**
 * @title RatingSender
 * @notice Sends rating updates via Hyperlane Mailbox to other chains.
 * @dev Security decisions (brief):
 *      - AccessControl (RATER_ROLE) gates who can send ratings.
 *      - Fee is retrieved from mailbox.quoteDispatch to avoid underpayment; excess is refunded.
 *      - CEI pattern: validations → effects (state updates) → interactions (refund only).
 *
 * Deployment assumptions (PoC):
 *      - `mailbox` is a valid Hyperlane Mailbox on the source chain (Ethereum).
 *      - Works with mocks in tests; production must point to audited Hyperlane deployments.
 */
contract RatingSender is Ownable, AccessControl {
    using TypeCasts for address;

    /// @notice Role identifier for authorized raters
    bytes32 public constant RATER_ROLE = keccak256("RATER_ROLE");

    /// @notice Hyperlane Mailbox contract address
    IMailbox public immutable mailbox;

    /// @notice Counter for tracking rating submissions
    uint256 public ratingCounter;

    /// @notice Mapping of rater to their submission count
    mapping(address => uint256) public raterSubmissionCount;

    /// @notice Mapping of message ID to rater address
    mapping(bytes32 => address) public messageIdToRater;

    /**
     * @notice Emitted when a rating is sent via Hyperlane
     * @param messageId The unique message identifier from Hyperlane
     * @param rater The address that submitted the rating
     * @param destinationDomain The destination chain ID
     * @param recipient The recipient address on destination chain
     * @param ratingData The encoded rating data
     * @param fee The fee paid for the message
     */
    event RatingSent(
        bytes32 indexed messageId,
        address indexed rater,
        uint32 indexed destinationDomain,
        address recipient,
        bytes ratingData,
        uint256 fee
    );

    /**
     * @notice Emitted when a rater is added
     * @param rater The address of the new rater
     */
    event RaterAdded(address indexed rater);

    /**
     * @notice Emitted when a rater is removed
     * @param rater The address of the removed rater
     */
    event RaterRemoved(address indexed rater);

    /**
     * @notice Emitted when mailbox address is updated
     * @param oldMailbox The previous mailbox address
     * @param newMailbox The new mailbox address
     */
    event MailboxUpdated(address indexed oldMailbox, address indexed newMailbox);

    /**
     * @notice Custom error for unauthorized rater
     * @param rater The address that attempted to send rating
     */
    error UnauthorizedRater(address rater);

    /**
     * @notice Custom error for invalid destination domain
     * @param domain The invalid destination domain
     */
    error InvalidDestinationDomain(uint32 domain);

    /**
     * @notice Custom error for invalid recipient address
     */
    error InvalidRecipient();

    /**
     * @notice Custom error for insufficient fee
     * @param required The required fee
     * @param provided The provided fee
     */
    error InsufficientFee(uint256 required, uint256 provided);

    /**
     * @param _mailbox The Hyperlane Mailbox contract address
     * @param _owner The owner address (will have admin role)
     */
    constructor(address _mailbox, address _owner) Ownable(_owner) {
        if (_mailbox == address(0)) revert InvalidRecipient();
        mailbox = IMailbox(_mailbox);

        // Grant admin role to owner
        _grantRole(DEFAULT_ADMIN_ROLE, _owner);
    }

    /**
     * @notice Sends a rating update via Hyperlane Mailbox
     * @param destinationDomain The destination chain ID (e.g., 137 for Polygon)
     * @param recipient The recipient contract address on destination chain
     * @param ratingData The encoded rating data (e.g., rating value, target, metadata)
     * @return messageId The unique message identifier from Hyperlane
     */
    function sendRating(
        uint32 destinationDomain,
        address recipient,
        bytes calldata ratingData
    ) external payable returns (bytes32 messageId) {
        // Check access control
        if (!hasRole(RATER_ROLE, msg.sender)) {
            revert UnauthorizedRater(msg.sender);
        }

        // Validate inputs
        if (destinationDomain == 0) {
            revert InvalidDestinationDomain(destinationDomain);
        }
        if (recipient == address(0)) {
            revert InvalidRecipient();
        }

        // Quote the fee required
        bytes32 recipientBytes32 = recipient.addressToBytes32();
        uint256 requiredFee = mailbox.quoteDispatch(
            destinationDomain,
            recipientBytes32,
            ratingData
        );

        // Check if sufficient fee is provided
        if (msg.value < requiredFee) {
            revert InsufficientFee(requiredFee, msg.value);
        }

        // Dispatch the message via Hyperlane
        messageId = mailbox.dispatch{value: requiredFee}(
            destinationDomain,
            recipientBytes32,
            ratingData
        );

        // Update state
        ratingCounter++;
        raterSubmissionCount[msg.sender]++;
        messageIdToRater[messageId] = msg.sender;

        // Emit event for off-chain monitoring
        emit RatingSent(
            messageId,
            msg.sender,
            destinationDomain,
            recipient,
            ratingData,
            requiredFee
        );

        // Refund excess payment if any
        uint256 excess = msg.value - requiredFee;
        if (excess > 0) {
            payable(msg.sender).transfer(excess);
        }
    }

    /**
     * @notice Quotes the fee required to send a rating
     * @param destinationDomain The destination chain ID
     * @param recipient The recipient contract address
     * @param ratingData The encoded rating data
     * @return fee The fee required in wei
     */
    function quoteRatingFee(
        uint32 destinationDomain,
        address recipient,
        bytes calldata ratingData
    ) external view returns (uint256 fee) {
        bytes32 recipientBytes32 = recipient.addressToBytes32();
        fee = mailbox.quoteDispatch(
            destinationDomain,
            recipientBytes32,
            ratingData
        );
    }

    /**
     * @notice Adds a new authorized rater
     * @param rater The address to grant RATER_ROLE
     */
    function addRater(address rater) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (rater == address(0)) revert InvalidRecipient();
        _grantRole(RATER_ROLE, rater);
        emit RaterAdded(rater);
    }

    /**
     * @notice Removes an authorized rater
     * @param rater The address to revoke RATER_ROLE
     */
    function removeRater(address rater) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _revokeRole(RATER_ROLE, rater);
        emit RaterRemoved(rater);
    }

    /**
     * @notice Batch adds multiple raters
     * @param raters Array of addresses to grant RATER_ROLE
     */
    function batchAddRaters(
        address[] calldata raters
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        for (uint256 i = 0; i < raters.length; i++) {
            if (raters[i] == address(0)) revert InvalidRecipient();
            _grantRole(RATER_ROLE, raters[i]);
            emit RaterAdded(raters[i]);
        }
    }

    /**
     * @notice Batch removes multiple raters
     * @param raters Array of addresses to revoke RATER_ROLE
     */
    function batchRemoveRaters(
        address[] calldata raters
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        for (uint256 i = 0; i < raters.length; i++) {
            _revokeRole(RATER_ROLE, raters[i]);
            emit RaterRemoved(raters[i]);
        }
    }

    /**
     * @notice Checks if an address is an authorized rater
     * @param rater The address to check
     * @return True if the address has RATER_ROLE
     */
    function isRater(address rater) external view returns (bool) {
        return hasRole(RATER_ROLE, rater);
    }

    /**
     * @notice Emergency function to withdraw excess ETH (if any)
     * @dev Only owner can withdraw
     */
    function withdraw() external onlyOwner {
        uint256 balance = address(this).balance;
        if (balance > 0) {
            payable(owner()).transfer(balance);
        }
    }
}

