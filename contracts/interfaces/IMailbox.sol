// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title IMailbox
 * @notice Interface for Hyperlane Mailbox contract
 * @dev Based on Hyperlane documentation: https://docs.hyperlane.xyz/docs/reference/messaging/send
 */
interface IMailbox {
    /**
     * @notice Dispatches a message to the destination domain and recipient
     * @param destinationDomain The destination chain ID (e.g., 137 for Polygon)
     * @param recipientAddress The recipient address (left-padded to bytes32)
     * @param messageBody The message body bytes
     * @return messageId The unique message identifier
     */
    function dispatch(
        uint32 destinationDomain,
        bytes32 recipientAddress,
        bytes calldata messageBody
    ) external payable returns (bytes32 messageId);

    /**
     * @notice Quotes the fee required for a dispatch call
     * @param destinationDomain The destination chain ID
     * @param recipientAddress The recipient address (left-padded to bytes32)
     * @param messageBody The message body bytes
     * @return fee The fee required in wei
     */
    function quoteDispatch(
        uint32 destinationDomain,
        bytes32 recipientAddress,
        bytes calldata messageBody
    ) external view returns (uint256 fee);

    /**
     * @notice Returns the required post-dispatch hook
     * @return hook The required hook address
     */
    function requiredHook() external view returns (address hook);

    /**
     * @notice Returns the default post-dispatch hook
     * @return hook The default hook address
     */
    function defaultHook() external view returns (address hook);
}

