// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "../interfaces/IMailbox.sol";

/**
 * @title MockMailbox
 * @notice Mock implementation of Hyperlane Mailbox for testing
 * @dev Supports both dispatch and handle for cross-chain testing
 */
contract MockMailbox is IMailbox {
    uint256 public constant DEFAULT_FEE = 0.001 ether;
    
    mapping(bytes32 => bool) public messages;
    uint256 public messageCount;
    
    // For simulating cross-chain messages
    mapping(uint32 => address) public domainToRecipient;
    
    // Track dispatched messages for delivery
    struct DispatchedMessage {
        uint32 destinationDomain;
        bytes32 recipientAddress;
        bytes messageBody;
        address sender;
        uint256 timestamp;
    }
    
    mapping(bytes32 => DispatchedMessage) public dispatchedMessages;

    event MessageDispatched(
        bytes32 indexed messageId,
        uint32 destinationDomain,
        bytes32 recipientAddress,
        bytes messageBody
    );

    event MessageHandled(
        bytes32 indexed messageId,
        uint32 origin,
        bytes32 sender,
        bytes messageBody
    );

    /**
     * @notice Dispatch a message (from source chain)
     */
    function dispatch(
        uint32 destinationDomain,
        bytes32 recipientAddress,
        bytes calldata messageBody
    ) external payable returns (bytes32 messageId) {
        messageId = keccak256(
            abi.encodePacked(
                block.timestamp,
                block.number,
                msg.sender,
                destinationDomain,
                recipientAddress,
                messageBody,
                messageCount
            )
        );
        
        messages[messageId] = true;
        dispatchedMessages[messageId] = DispatchedMessage({
            destinationDomain: destinationDomain,
            recipientAddress: recipientAddress,
            messageBody: messageBody,
            sender: msg.sender,
            timestamp: block.timestamp
        });
        messageCount++;
        
        emit MessageDispatched(messageId, destinationDomain, recipientAddress, messageBody);
    }

    /**
     * @notice Simulate message delivery to recipient (for testing)
     * @dev In real Hyperlane, this is done by the protocol, here we simulate it
     */
    function deliverMessage(
        bytes32 messageId,
        uint32 origin,
        bytes32 sender
    ) external {
        DispatchedMessage memory message = dispatchedMessages[messageId];
        require(message.timestamp > 0, "Message not found");
        
        // Get recipient contract
        address recipient = domainToRecipient[message.destinationDomain];
        require(recipient != address(0), "Recipient not set");
        
        // Call handle function on recipient
        (bool success, ) = recipient.call(
            abi.encodeWithSignature(
                "handle(uint32,bytes32,bytes)",
                origin,
                sender,
                message.messageBody
            )
        );
        require(success, "Handle call failed");
        
        emit MessageHandled(messageId, origin, sender, message.messageBody);
    }

    /**
     * @notice Set recipient contract for a domain (for testing)
     */
    function setRecipient(uint32 domain, address recipient) external {
        domainToRecipient[domain] = recipient;
    }

    function quoteDispatch(
        uint32 /* destinationDomain */,
        bytes32 /* recipientAddress */,
        bytes calldata /* messageBody */
    ) external pure returns (uint256 fee) {
        return DEFAULT_FEE;
    }

    function requiredHook() external pure returns (address) {
        return address(0);
    }

    function defaultHook() external pure returns (address) {
        return address(0);
    }
}

