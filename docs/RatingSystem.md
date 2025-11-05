### Rating System Architecture (Hyperlane-based)

#### Overview
- RatingSender (Ethereum): Gate-kept contract that packages and dispatches ratings cross-chain via Hyperlane Mailbox.
- RatingConsumer (Arbitrum): Verified receiver that accepts/validates ratings, stores them, and serves an LTV policy.

#### RatingSender (Ethereum)
- State and roles
  - `mailbox: IMailbox` – Hyperlane Mailbox on Ethereum.
  - `RATER_ROLE` (AccessControl) – only addresses with this role can send ratings.
  - Accounting: `ratingCounter`, `raterSubmissionCount[address]`, `messageIdToRater[bytes32]`.
- Core function: `sendRating(uint32 destinationDomain, address recipient, bytes ratingData) payable returns (bytes32 messageId)`
  - Requires: caller has `RATER_ROLE`.
  - Validates: `destinationDomain != 0`, `recipient != address(0)`.
  - Quotes fee: `mailbox.quoteDispatch(domain, addressToBytes32(recipient), ratingData)`.
  - Enforces fee: `msg.value >= requiredFee`. Refunds any excess back to the sender.
  - Dispatches: `messageId = mailbox.dispatch{value: requiredFee}(...);`.
  - Updates state counters and maps `messageId -> rater`.
  - Emits `RatingSent(messageId, rater, destinationDomain, recipient, ratingData, requiredFee)`.
- Security rationale
  - AccessControl gates the sender to prevent unauthorized dispatches.
  - Uses mailbox quote to avoid underpayment reverts.
  - Checks-Effects-Interactions pattern; fee refund is simple and safe.

#### RatingConsumer (Arbitrum)
- State and parameters
  - `mailbox: IMailbox` – only this address can call `handle` (entrypoint).
  - `ethereumDomain: uint32` – expected origin domain (1 for Ethereum mainnet).
  - `authorizedSender: address` – trusted `RatingSender` on Ethereum.
  - `maxRatingAge: uint256` – maximum acceptable staleness window (default 30 days).
  - `borrowerRatings`: mapping(address => Rating { score, timestamp, blockNumber, messageId }).
  - `processedMessages`: mapping(bytes32 => bool) – replay protection.
- Receiving: `handle(uint32 origin, bytes32 senderBytes32, bytes message)`
  - Restricts caller: `require(msg.sender == mailbox)`.
  - Verifies origin: `origin == ethereumDomain`.
  - Verifies sender: bytes32 -> address, must equal `authorizedSender`.
  - Replay protection: `messageId = keccak256(origin, senderBytes32, message)`; revert if already processed.
  - Decodes message: `(address borrower, uint8 score, uint256 timestamp)`.
  - Validates: `score <= 100`; not stale (`block.timestamp - timestamp <= maxRatingAge`).
  - Stores rating, marks processed, emits `RatingReceived(borrower, score, messageId, origin)`.
- LTV policy: `getBorrowerLTV(address borrower) returns (uint256)`
  - No rating: 40%.
  - Stale rating: 40%.
  - Score >= 80: 75%.
  - Score 50–79: 60%.
  - Score < 50: 40%.
- Admin
  - `setAuthorizedSender(address)`: updates trusted sender.
  - `setMaxRatingAge(uint256)`: tunes staleness window.
- Security rationale
  - Strict mailbox-only entrypoint and origin/sender verification prevent spoofing.
  - Deterministic `messageId` prevents replay.
  - Stale data is rejected.

#### Message Format
- Body: `abi.encode(address borrower, uint8 score, uint256 timestamp)`.
- Destination: recipient is the `RatingConsumer` on Arbitrum (converted with `TypeCasts.addressToBytes32`).

#### Deployment Assumptions (PoC)
- RatingSender is deployed on Ethereum pointing to the real Hyperlane Mailbox; `RATER_ROLE` assigned to authorized raters.
- RatingConsumer is deployed on Arbitrum with:
  - `ethereumDomain = 1`.
  - `authorizedSender =` RatingSender address on Ethereum.
  - `mailbox =` Hyperlane Mailbox on Arbitrum.
- For local tests, a `MockMailbox` can be used to simulate dispatch/delivery; production must use Hyperlane’s audited deployments/agents.

#### Typical Flow
1. Rater calls `RatingSender.sendRating(42161, ratingConsumer, abi.encode(borrower, score, timestamp))` with the quoted fee.
2. Hyperlane delivers to Arbitrum; the Mailbox calls `RatingConsumer.handle(...)`.
3. RatingConsumer verifies origin + sender, checks replay/staleness, persists rating, and emits `RatingReceived`.
4. Off-chain services can index `RatingSent` and `RatingReceived`. On-chain consumers call `getBorrowerLTV(borrower)`.

#### Testing Notes
- `MockMailbox`: For unit/E2E tests, one shared mock Mailbox can simulate cross-chain delivery via `deliverMessage(messageId, origin, senderBytes32)`.
- Forked nodes: For integration against real state, run separate forks for Ethereum and Arbitrum and route via real Hyperlane where available.


