const { expect } = require("chai");
const { loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

/**
 * @title End-to-End Test: RatingSender (Ethereum) -> RatingConsumer (Arbitrum)
 * @notice Tests the complete flow from sending rating on Ethereum to receiving on Arbitrum
 */
describe("End-to-End: RatingSender -> RatingConsumer", function () {
  const ETHEREUM_DOMAIN = 1;
  const ARBITRUM_DOMAIN = 42161;
  
  async function deployE2EFixture() {
    const [owner, rater, borrower] = await ethers.getSigners();
    
    // Deploy a single MockMailbox used by both chains for testing
    const MockMailbox = await ethers.getContractFactory("MockMailbox");
    const mailbox = await MockMailbox.deploy();
    
    // Deploy RatingSender on Ethereum
    const RatingSender = await ethers.getContractFactory("RatingSender");
    const ratingSender = await RatingSender.deploy(
      await mailbox.getAddress(),
      owner.address
    );
    
    // Deploy RatingConsumer on Arbitrum
    const RatingConsumer = await ethers.getContractFactory("RatingConsumer");
    const ratingConsumer = await RatingConsumer.deploy(
      await mailbox.getAddress(),
      ETHEREUM_DOMAIN,
      await ratingSender.getAddress(),
      owner.address,
      30 * 24 * 60 * 60 // 30 days
    );
    
    // Set up cross-chain routing
    // Set RatingConsumer as recipient for messages destined to ARBITRUM_DOMAIN
    await mailbox.setRecipient(ARBITRUM_DOMAIN, await ratingConsumer.getAddress());
    
    // Add rater to RatingSender
    await ratingSender.addRater(rater.address);
    
    return {
      ratingSender,
      ratingConsumer,
      mailbox,
      owner,
      rater,
      borrower,
    };
  }

  describe("Complete Cross-Chain Flow", function () {
    it("Should send rating from Ethereum and receive on Arbitrum", async function () {
      const {
        ratingSender,
        ratingConsumer,
        mailbox,
        rater,
        borrower,
      } = await loadFixture(deployE2EFixture);

      const borrowerAddress = borrower.address;
      const ratingScore = 85;
      const timestamp = Math.floor(Date.now() / 1000);
      
      // Step 1: Encode rating data
      const ratingData = ethers.AbiCoder.defaultAbiCoder().encode(
        ["address", "uint8", "uint256"],
        [borrowerAddress, ratingScore, timestamp]
      );
      
      console.log("Rating data:", ratingData);
      console.log("Borrower address:", borrowerAddress);
      console.log("Rating score:", ratingScore);
      console.log("Timestamp:", timestamp);

      // Step 2: Quote fee on Ethereum
      const fee = await ratingSender.quoteRatingFee(
        ARBITRUM_DOMAIN,
        await ratingConsumer.getAddress(),
        ratingData
      );

      console.log("Fee:", fee.toString());
      
      // Step 3: Send rating from Ethereum (RatingSender)
      const tx = await ratingSender.connect(rater).sendRating(
        ARBITRUM_DOMAIN,
        await ratingConsumer.getAddress(),
        ratingData,
        { value: fee }
      );
      
      const receipt = await tx.wait();
      
      // Extract messageId from RatingSent event
      const ratingSentEvent = receipt.logs.find(
        (log) => {
          try {
            const parsed = ratingSender.interface.parseLog(log);
            return parsed && parsed.name === "RatingSent";
          } catch {
            return false;
          }
        }
      );
      
      expect(ratingSentEvent).to.not.be.undefined;
      const parsedEvent = ratingSender.interface.parseLog(ratingSentEvent);
      const messageId = parsedEvent.args.messageId;
      
      // Step 4: Simulate message delivery from Ethereum to Arbitrum
      // In real Hyperlane, this is done by the protocol, here we simulate it
      const senderBytes32 = ethers.zeroPadValue(await ratingSender.getAddress(), 32);
      
      // Deliver message via the shared mailbox
      await mailbox.deliverMessage(messageId, ETHEREUM_DOMAIN, senderBytes32);
      
      // Step 5: Verify rating was received and stored on Arbitrum
      const rating = await ratingConsumer.getBorrowerRating(borrowerAddress);
      expect(rating.score).to.equal(ratingScore);
      expect(rating.timestamp).to.equal(timestamp);
      
      // Step 6: Verify LTV calculation
      const ltv = await ratingConsumer.getBorrowerLTV(borrowerAddress);
      expect(ltv).to.equal(75); // High rating (85) should give 75% LTV
    });

    it("Should handle different rating scores and return correct LTV", async function () {
      const {
        ratingSender,
        ratingConsumer,
        mailbox,
        rater,
      } = await loadFixture(deployE2EFixture);

      const testCases = [
        { score: 90, expectedLTV: 75 }, // High rating
        { score: 65, expectedLTV: 60 }, // Medium rating
        { score: 30, expectedLTV: 40 }, // Low rating
      ];

      for (let i = 0; i < testCases.length; i++) {
        const { score, expectedLTV } = testCases[i];
        const borrower = ethers.Wallet.createRandom().address;
        const timestamp = Math.floor(Date.now() / 1000);
        
        const ratingData = ethers.AbiCoder.defaultAbiCoder().encode(
          ["address", "uint8", "uint256"],
          [borrower, score, timestamp]
        );
        
        const fee = await ratingSender.quoteRatingFee(
          ARBITRUM_DOMAIN,
          await ratingConsumer.getAddress(),
          ratingData
        );
        
        // Send rating
        const tx = await ratingSender.connect(rater).sendRating(
          ARBITRUM_DOMAIN,
          await ratingConsumer.getAddress(),
          ratingData,
          { value: fee }
        );
        
        const receipt = await tx.wait();
        const ratingSentEvent = receipt.logs.find(
          (log) => {
            try {
              const parsed = ratingSender.interface.parseLog(log);
              return parsed && parsed.name === "RatingSent";
            } catch {
              return false;
            }
          }
        );
        
        const parsedEvent = ratingSender.interface.parseLog(ratingSentEvent);
        const messageId = parsedEvent.args.messageId;
        
        // Deliver message
        const senderBytes32 = ethers.zeroPadValue(await ratingSender.getAddress(), 32);
        await mailbox.deliverMessage(messageId, ETHEREUM_DOMAIN, senderBytes32);
        
        // Verify LTV
        const ltv = await ratingConsumer.getBorrowerLTV(borrower);
        expect(ltv).to.equal(expectedLTV, `Rating ${score} should give LTV ${expectedLTV}`);
      }
    });

    it("Should reject unauthorized sender on Arbitrum", async function () {
      const {
        ratingSender,
        ratingConsumer,
        mailbox,
        rater,
        borrower,
      } = await loadFixture(deployE2EFixture);

      const ratingData = ethers.AbiCoder.defaultAbiCoder().encode(
        ["address", "uint8", "uint256"],
        [borrower.address, 85, Math.floor(Date.now() / 1000)]
      );
      
      const fee = await ratingSender.quoteRatingFee(
        ARBITRUM_DOMAIN,
        await ratingConsumer.getAddress(),
        ratingData
      );
      
      // Send from unauthorized address (not RatingSender)
      const unauthorizedSender = ethers.Wallet.createRandom().address;
      const unauthorizedBytes32 = ethers.zeroPadValue(unauthorizedSender, 32);
      
      // Create a dispatched message to obtain a valid messageId
      const tx = await ratingSender.connect(rater).sendRating(
        ARBITRUM_DOMAIN,
        await ratingConsumer.getAddress(),
        ratingData,
        { value: fee }
      );
      const rcpt = await tx.wait();
      const ratingSentEvent = rcpt.logs.find((log) => { try { return ratingSender.interface.parseLog(log).name === "RatingSent"; } catch { return false; } });
      const messageId = ratingSender.interface.parseLog(ratingSentEvent).args.messageId;

      // Attempt delivery with unauthorized sender
      await expect(
        mailbox.deliverMessage(messageId, ETHEREUM_DOMAIN, unauthorizedBytes32)
      ).to.be.reverted; // deliver should fail inside consumer's handle
    });

    it("Should prevent replay attacks", async function () {
      const {
        ratingSender,
        ratingConsumer,
        mailbox,
        rater,
        borrower,
      } = await loadFixture(deployE2EFixture);

      const ratingData = ethers.AbiCoder.defaultAbiCoder().encode(
        ["address", "uint8", "uint256"],
        [borrower.address, 85, Math.floor(Date.now() / 1000)]
      );
      
      const senderBytes32 = ethers.zeroPadValue(await ratingSender.getAddress(), 32);
      
      // Dispatch and deliver once
      const fee = await ratingSender.quoteRatingFee(ARBITRUM_DOMAIN, await ratingConsumer.getAddress(), ratingData);
      const tx = await ratingSender.connect(rater).sendRating(
        ARBITRUM_DOMAIN,
        await ratingConsumer.getAddress(),
        ratingData,
        { value: fee }
      );
      const rcpt = await tx.wait();
      const ratingSentEvent = rcpt.logs.find((log) => { try { return ratingSender.interface.parseLog(log).name === "RatingSent"; } catch { return false; } });
      const messageId = ratingSender.interface.parseLog(ratingSentEvent).args.messageId;

      // First delivery
      await mailbox.deliverMessage(messageId, ETHEREUM_DOMAIN, senderBytes32);
      // Replay delivery should fail
      await expect(
        mailbox.deliverMessage(messageId, ETHEREUM_DOMAIN, senderBytes32)
      ).to.be.reverted;
    });
  });
});

