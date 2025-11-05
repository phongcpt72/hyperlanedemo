# Hyperlane Rating System

Hardhat project for cross-chain rating system using Hyperlane Mailbox protocol.

## Overview

This project implements a complete cross-chain rating system:

### RatingSender (Ethereum)
- Sends rating updates via Hyperlane Mailbox
- Access control for authorized raters
- Event emissions for off-chain monitoring
- Fee estimation and automatic refunds

### RatingConsumer (Arbitrum)
- Receives cross-chain rating messages via Hyperlane Mailbox
- Stores borrower ratings (address => rating score 0-100)
- Provides `getBorrowerLTV(address borrower)` function with rating-based LTV calculation
- Security checks:
  - Message origin verification (only accept from authorized Ethereum sender)
  - Replay protection
  - Stale data handling (reject ratings older than X days)

## Setup

1. Install dependencies:
```bash
npm install
```

2. (Optional) Create `.env` file for custom RPC:
```bash
MAINNET_RPC_URL=https://eth-mainnet.g.alchemy.com/v2/YOUR_API_KEY
ARBITRUM_RPC_URL=https://arb1.arbitrum.io/rpc
MAILBOX_ADDRESS=0xc005dc82818d67AF737725bD4bf75435d065D239
ARBITRUM_MAILBOX_ADDRESS=0x... # Arbitrum Mailbox address
ETHEREUM_RATING_SENDER_ADDRESS=0x... # RatingSender address on Ethereum
```

## Network Configuration

The project supports:
- **Ethereum Mainnet Fork:**
  - Block number: 18422582
  - RPC URL: https://eth.llamarpc.com (or from `.env`)
  - Chain ID: 1

- **Arbitrum One:**
  - RPC URL: https://arb1.arbitrum.io/rpc (or from `.env`)
  - Chain ID: 42161

Configuration is in `hardhat.config.js`.

## Usage

### Compile Contracts
```bash
npm run compile
```

### Run Tests
```bash
npm test
```

### Deploy Contracts

#### RatingSender (Ethereum)

1. **Start a forked node** (Terminal 1):
```bash
npm run node
```

2. **Deploy the contract** (Terminal 2):
```bash
npm run deploy:rating
```

This will:
- Impersonate wallet `0xa7ECcdb9Be08178f896c26b7BbD8C3D4E844d9Ba`
- Deploy RatingSender contract
- Set the deployer as an authorized rater

#### RatingConsumer (Arbitrum)

```bash
npm run deploy:consumer
```

**Note:** Set environment variables in `.env`:
- `ARBITRUM_MAILBOX_ADDRESS` - Hyperlane Mailbox on Arbitrum
- `ETHEREUM_RATING_SENDER_ADDRESS` - RatingSender address on Ethereum

## Contract Features

### RatingSender Contract (Ethereum)

**Main Functions:**
- `sendRating(destinationDomain, recipient, ratingData)` - Send rating via Hyperlane
- `quoteRatingFee(destinationDomain, recipient, ratingData)` - Get fee estimate
- `addRater(address)` - Add authorized rater (admin only)
- `removeRater(address)` - Remove rater (admin only)
- `batchAddRaters(address[])` - Batch add raters
- `batchRemoveRaters(address[])` - Batch remove raters
- `isRater(address)` - Check if address is authorized

**Events:**
- `RatingSent` - Emitted when rating is sent (includes messageId, rater, destination, fee)
- `RaterAdded` - Emitted when rater is authorized
- `RaterRemoved` - Emitted when rater is revoked

**Access Control:**
- Only addresses with `RATER_ROLE` can send ratings
- Owner has `DEFAULT_ADMIN_ROLE` to manage raters

### RatingConsumer Contract (Arbitrum)

**Main Functions:**
- `handle(origin, sender, message)` - Receives rating messages from Hyperlane (called by Mailbox)
- `getBorrowerLTV(address borrower)` - Returns LTV based on rating:
  - Rating 80+: 75% LTV
  - Rating 50-79: 60% LTV
  - Rating <50: 40% LTV
  - No rating: 40% LTV (default conservative)
- `getBorrowerRating(address borrower)` - Get rating details
- `setAuthorizedSender(address)` - Update authorized sender (owner only)
- `setMaxRatingAge(uint256)` - Update max rating age (owner only)

**Security Features:**
- ✅ Message origin verification (only accepts from Ethereum domain)
- ✅ Authorized sender verification (only accepts from RatingSender contract)
- ✅ Replay protection (tracks processed message IDs)
- ✅ Stale data handling (rejects ratings older than maxRatingAge)

**Events:**
- `RatingReceived` - Emitted when rating is received and stored
- `AuthorizedSenderUpdated` - Emitted when sender is updated
- `MaxRatingAgeUpdated` - Emitted when max age is updated

## Contract Files

- `contracts/RatingSender.sol` - Rating sender contract (Ethereum)
- `contracts/RatingConsumer.sol` - Rating consumer contract (Arbitrum)
- `contracts/interfaces/IMailbox.sol` - Hyperlane Mailbox interface
- `contracts/libraries/TypeCasts.sol` - Address conversion utilities
- `contracts/mocks/MockMailbox.sol` - Mock for testing

## Testing

### Unit Tests

**RatingSender Tests** (`test/RatingSender.test.js`):
- Deployment
- Access control
- Rating sending
- Fee estimation
- Batch operations

**RatingConsumer Tests** (`test/RatingConsumer.test.js`):
- Deployment
- Security checks (unauthorized sender, wrong domain, replay protection, stale data)
- Rating storage
- LTV calculation for different ratings
- Admin functions

### End-to-End Tests

**Cross-Chain Tests** (`test/RatingSenderToConsumer.test.js`):
- Complete flow: RatingSender (Ethereum) → RatingConsumer (Arbitrum)
- Different rating scores and LTV calculations
- Security verification (unauthorized sender, replay attacks)
- Full integration test with MockMailbox simulating cross-chain delivery

## Example Usage

### Sending Rating (Ethereum)

```solidity
// Encode rating data
bytes memory ratingData = abi.encode(
    borrowerAddress,
    uint8(85), // rating score
    block.timestamp
);

// Quote fee
uint256 fee = ratingSender.quoteRatingFee(
    42161, // Arbitrum
    ratingConsumerAddress,
    ratingData
);

// Send rating
bytes32 messageId = ratingSender.sendRating{value: fee}(
    42161, // Arbitrum
    ratingConsumerAddress,
    ratingData
);
```

### Receiving Rating & Getting LTV (Arbitrum)

```solidity
// Rating is automatically received via handle() function called by Hyperlane Mailbox

// Get borrower LTV based on rating
uint256 ltv = ratingConsumer.getBorrowerLTV(borrowerAddress);
// Returns: 75% for rating >= 80, 60% for 50-79, 40% for <50 or no rating

// Get rating details
(uint8 score, uint256 timestamp, uint256 blockNumber, bytes32 messageId) = 
    ratingConsumer.getBorrowerRating(borrowerAddress);
```

## References

- [Hyperlane Send Documentation](https://docs.hyperlane.xyz/docs/reference/messaging/send)
- [Hyperlane Mailbox Interface](./contracts/interfaces/IMailbox.sol)
# hyperlanedemo
