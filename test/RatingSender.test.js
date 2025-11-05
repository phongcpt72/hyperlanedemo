const { expect } = require("chai");
const { loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { impersonateAccount } = require("@nomicfoundation/hardhat-network-helpers");

describe("RatingSender", function () {
  // Mock mailbox address for testing
  const MOCK_MAILBOX = "0x1234567890123456789012345678901234567890";
  const POLYGON_DOMAIN = 137; // Polygon mainnet
  
  // Get properly checksummed address
  let POLYGON_RECIPIENT;

  before(async function() {
    // Use a simple test address that's properly checksummed
    POLYGON_RECIPIENT = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"; // Standard test account
  });

  async function deployRatingSenderFixture() {
    const [owner, rater1, rater2, unauthorized] = await ethers.getSigners();

    // Deploy mock mailbox for testing
    const MockMailbox = await ethers.getContractFactory("MockMailbox");
    const mockMailbox = await MockMailbox.deploy();
    const mockMailboxAddress = await mockMailbox.getAddress();

    // Deploy RatingSender
    const RatingSender = await ethers.getContractFactory("RatingSender");
    const ratingSender = await RatingSender.deploy(
      mockMailboxAddress,
      owner.address
    );

    return {
      ratingSender,
      mockMailbox,
      owner,
      rater1,
      rater2,
      unauthorized,
    };
  }

  describe("Deployment", function () {
    it("Should set the right owner and mailbox", async function () {
      const { ratingSender, mockMailbox, owner } = await loadFixture(
        deployRatingSenderFixture
      );

      expect(await ratingSender.owner()).to.equal(owner.address);
      expect(await ratingSender.mailbox()).to.equal(await mockMailbox.getAddress());
    });

    it("Should initialize with zero rating counter", async function () {
      const { ratingSender } = await loadFixture(deployRatingSenderFixture);

      expect(await ratingSender.ratingCounter()).to.equal(0);
    });
  });

  describe("Access Control", function () {
    it("Should allow owner to add raters", async function () {
      const { ratingSender, owner, rater1 } = await loadFixture(
        deployRatingSenderFixture
      );

      await expect(ratingSender.connect(owner).addRater(rater1.address))
        .to.emit(ratingSender, "RaterAdded")
        .withArgs(rater1.address);

      expect(await ratingSender.isRater(rater1.address)).to.be.true;
    });

    it("Should allow owner to remove raters", async function () {
      const { ratingSender, owner, rater1 } = await loadFixture(
        deployRatingSenderFixture
      );

      await ratingSender.connect(owner).addRater(rater1.address);
      await expect(ratingSender.connect(owner).removeRater(rater1.address))
        .to.emit(ratingSender, "RaterRemoved")
        .withArgs(rater1.address);

      expect(await ratingSender.isRater(rater1.address)).to.be.false;
    });

    it("Should revert when unauthorized tries to add rater", async function () {
      const { ratingSender, rater1, unauthorized } = await loadFixture(
        deployRatingSenderFixture
      );

      await expect(
        ratingSender.connect(unauthorized).addRater(rater1.address)
      ).to.be.revertedWithCustomError(ratingSender, "AccessControlUnauthorizedAccount");
    });

    it("Should revert when unauthorized rater tries to send rating", async function () {
      const { ratingSender, unauthorized } = await loadFixture(
        deployRatingSenderFixture
      );

      const ratingData = ethers.toUtf8Bytes("test rating");
      await expect(
        ratingSender.connect(unauthorized).sendRating(
          POLYGON_DOMAIN,
          POLYGON_RECIPIENT,
          ratingData,
          { value: ethers.parseEther("0.01") }
        )
      ).to.be.revertedWithCustomError(ratingSender, "UnauthorizedRater");
    });
  });

  describe("Sending Ratings", function () {
    it("Should allow authorized rater to send rating", async function () {
      const { ratingSender, mockMailbox, owner, rater1 } = await loadFixture(
        deployRatingSenderFixture
      );

      // Add rater
      await ratingSender.connect(owner).addRater(rater1.address);

      // Quote fee
      const ratingData = ethers.toUtf8Bytes("test rating");
      const fee = await ratingSender.quoteRatingFee(
        POLYGON_DOMAIN,
        POLYGON_RECIPIENT,
        ratingData
      );

      // Send rating
      const tx = await ratingSender.connect(rater1).sendRating(
        POLYGON_DOMAIN,
        POLYGON_RECIPIENT,
        ratingData,
        { value: fee }
      );

      await expect(tx)
        .to.emit(ratingSender, "RatingSent")
        .withArgs(
          (messageId) => messageId !== ethers.ZeroHash,
          rater1.address,
          POLYGON_DOMAIN,
          POLYGON_RECIPIENT,
          ratingData,
          fee
        );

      // Check state updates
      expect(await ratingSender.ratingCounter()).to.equal(1);
      expect(await ratingSender.raterSubmissionCount(rater1.address)).to.equal(1);
    });

    it("Should revert with insufficient fee", async function () {
      const { ratingSender, owner, rater1 } = await loadFixture(
        deployRatingSenderFixture
      );

      await ratingSender.connect(owner).addRater(rater1.address);

      const ratingData = ethers.toUtf8Bytes("test rating");
      const requiredFee = await ratingSender.quoteRatingFee(
        POLYGON_DOMAIN,
        POLYGON_RECIPIENT,
        ratingData
      );

      const insufficientFee = requiredFee - 1n;

      await expect(
        ratingSender.connect(rater1).sendRating(
          POLYGON_DOMAIN,
          POLYGON_RECIPIENT,
          ratingData,
          { value: insufficientFee }
        )
      ).to.be.revertedWithCustomError(ratingSender, "InsufficientFee");
    });

    it("Should refund excess payment", async function () {
      const { ratingSender, owner, rater1 } = await loadFixture(
        deployRatingSenderFixture
      );

      await ratingSender.connect(owner).addRater(rater1.address);

      const ratingData = ethers.toUtf8Bytes("test rating");
      const requiredFee = await ratingSender.quoteRatingFee(
        POLYGON_DOMAIN,
        POLYGON_RECIPIENT,
        ratingData
      );

      const excessPayment = requiredFee + ethers.parseEther("0.1");
      const initialBalance = await ethers.provider.getBalance(rater1.address);

      const tx = await ratingSender.connect(rater1).sendRating(
        POLYGON_DOMAIN,
        POLYGON_RECIPIENT,
        ratingData,
        { value: excessPayment }
      );

      const receipt = await tx.wait();
      const gasUsed = receipt.gasUsed * receipt.gasPrice;
      const finalBalance = await ethers.provider.getBalance(rater1.address);

      // Should refund excess (accounting for gas)
      const expectedBalance = initialBalance - requiredFee - gasUsed;
      expect(finalBalance).to.be.closeTo(expectedBalance, ethers.parseEther("0.001"));
    });
  });

  describe("Batch Operations", function () {
    it("Should allow batch adding raters", async function () {
      const { ratingSender, owner, rater1, rater2 } = await loadFixture(
        deployRatingSenderFixture
      );

      await ratingSender.connect(owner).batchAddRaters([rater1.address, rater2.address]);

      expect(await ratingSender.isRater(rater1.address)).to.be.true;
      expect(await ratingSender.isRater(rater2.address)).to.be.true;
    });

    it("Should allow batch removing raters", async function () {
      const { ratingSender, owner, rater1, rater2 } = await loadFixture(
        deployRatingSenderFixture
      );

      await ratingSender.connect(owner).batchAddRaters([rater1.address, rater2.address]);
      await ratingSender.connect(owner).batchRemoveRaters([rater1.address, rater2.address]);

      expect(await ratingSender.isRater(rater1.address)).to.be.false;
      expect(await ratingSender.isRater(rater2.address)).to.be.false;
    });
  });
});

