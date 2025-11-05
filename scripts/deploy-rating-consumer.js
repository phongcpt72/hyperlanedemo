const hre = require("hardhat");

// Arbitrum domain ID
const ARBITRUM_DOMAIN = 42161;

async function main() {
  console.log("🚀 Deploying RatingConsumer Contract on Arbitrum\n");

  // Get deployer
  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploying with:", deployer.address);

  // Get addresses from environment or use defaults
  const mailboxAddress = process.env.ARBITRUM_MAILBOX_ADDRESS || "0x0000000000000000000000000000000000000000";
  const authorizedSenderAddress = process.env.ETHEREUM_RATING_SENDER_ADDRESS || "0x0000000000000000000000000000000000000000";
  
  if (mailboxAddress === "0x0000000000000000000000000000000000000000") {
    console.error("⚠️  Please set ARBITRUM_MAILBOX_ADDRESS in .env");
    process.exit(1);
  }
  
  if (authorizedSenderAddress === "0x0000000000000000000000000000000000000000") {
    console.error("⚠️  Please set ETHEREUM_RATING_SENDER_ADDRESS in .env");
    process.exit(1);
  }

  console.log("📮 Mailbox address:", mailboxAddress);
  console.log("✅ Authorized sender (Ethereum):", authorizedSenderAddress);

  // Deploy RatingConsumer
  console.log("\n📝 Deploying RatingConsumer...");
  const RatingConsumer = await hre.ethers.getContractFactory("RatingConsumer");
  const ratingConsumer = await RatingConsumer.deploy(
    mailboxAddress,
    1, // Ethereum domain ID
    authorizedSenderAddress,
    deployer.address,
    30 * 24 * 60 * 60 // 30 days max rating age
  );

  await ratingConsumer.waitForDeployment();
  const ratingConsumerAddress = await ratingConsumer.getAddress();

  console.log("\n✅ RatingConsumer deployed!");
  console.log("Contract address:", ratingConsumerAddress);
  console.log("Owner:", deployer.address);
  console.log("Mailbox:", mailboxAddress);
  console.log("Authorized sender:", authorizedSenderAddress);

  // Verify contract
  const mailbox = await ratingConsumer.mailbox();
  const authorizedSender = await ratingConsumer.authorizedSender();
  const ethereumDomain = await ratingConsumer.ethereumDomain();
  const maxRatingAge = await ratingConsumer.maxRatingAge();

  console.log("\n📋 Verification:");
  console.log("Mailbox:", mailbox);
  console.log("Authorized sender:", authorizedSender);
  console.log("Ethereum domain:", ethereumDomain.toString());
  console.log("Max rating age:", maxRatingAge.toString(), "seconds");

  console.log("\n✨ Deployment complete!");
  console.log("\n💡 Next steps:");
  console.log("1. Update RatingSender on Ethereum to use this address as recipient");
  console.log("2. Configure Hyperlane ISM to allow messages from authorized sender");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

