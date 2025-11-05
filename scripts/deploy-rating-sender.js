const hre = require("hardhat");
const { impersonateAccount } = require("@nomicfoundation/hardhat-network-helpers");

const IMPERSONATED_ADDRESS = "0xa7ECcdb9Be08178f896c26b7BbD8C3D4E844d9Ba";

// Hyperlane Mailbox address on Ethereum mainnet
// Update this based on your network
const MAINNET_MAILBOX = "0xc005dc82818d67AF737725bD4bf75435d065D239";

async function main() {
  console.log("🚀 Deploying RatingSender Contract\n");

  // Check if we're on a forked network
  const blockNumber = await hre.ethers.provider.getBlockNumber();
  console.log("📦 Current block:", blockNumber);

  let deployer;
  if (blockNumber > 0) {
    // Fork is active, impersonate the wallet
    console.log("Impersonating address:", IMPERSONATED_ADDRESS);
    await impersonateAccount(IMPERSONATED_ADDRESS);
    deployer = await hre.ethers.getSigner(IMPERSONATED_ADDRESS);
    
    const balance = await hre.ethers.provider.getBalance(IMPERSONATED_ADDRESS);
    console.log("Balance:", hre.ethers.formatEther(balance), "ETH\n");
  } else {
    // Use default signer
    [deployer] = await hre.ethers.getSigners();
    console.log("Deploying with:", deployer.address);
  }

  // Get mailbox address (use mainnet mailbox or allow override)
  const mailboxAddress = process.env.MAILBOX_ADDRESS || MAINNET_MAILBOX;
  console.log("📮 Mailbox address:", mailboxAddress);

  // Deploy RatingSender
  console.log("\n📝 Deploying RatingSender...");
  const RatingSender = await hre.ethers.getContractFactory("RatingSender");
  const ratingSender = await RatingSender.deploy(mailboxAddress, deployer.address);

  await ratingSender.waitForDeployment();
  const ratingSenderAddress = await ratingSender.getAddress();

  console.log("\n✅ RatingSender deployed!");
  console.log("Contract address:", ratingSenderAddress);
  console.log("Owner:", deployer.address);
  console.log("Mailbox:", mailboxAddress);

  // Verify contract
  const mailbox = await ratingSender.mailbox();
  const owner = await ratingSender.owner();
  console.log("\n📋 Verification:");
  console.log("Mailbox:", mailbox);
  console.log("Owner:", owner);

  // Add deployer as a rater for testing
  console.log("\n➕ Adding deployer as authorized rater...");
  const tx = await ratingSender.addRater(deployer.address);
  await tx.wait();
  console.log("✅ Deployer added as rater");

  const isRater = await ratingSender.isRater(deployer.address);
  console.log("Is deployer a rater?", isRater);

  console.log("\n✨ Deployment complete!");
  console.log("\n💡 Next steps:");
  console.log("1. Add raters: ratingSender.addRater(address)");
  console.log("2. Send rating: ratingSender.sendRating(destinationDomain, recipient, ratingData)");
  console.log("3. Quote fee: ratingSender.quoteRatingFee(destinationDomain, recipient, ratingData)");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

