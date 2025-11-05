## Aave x Hyperlane Rating Feed Integration (Technical Brief)

ASCII architecture
```
+------------------+         +----------------+        +---------------------+
| Authorized Rater | --(1)-> | RatingSender   | --(2)->| Hyperlane Mailbox   |
| (RATER_ROLE)     |         | (Ethereum)     |        | (Ethereum)          |
+------------------+         +----------------+        +----------+----------+
                                                                    |
                                                              Cross-chain
                                                                    v
                                                          +---------+----------+
                                                          | Hyperlane Mailbox  |
                                                          | (Arbitrum)         |
                                                          +---------+----------+
                                                                    |
                                                             handle(origin,sender,msg)
                                                                    v
                                                          +---------+----------+
                                                          | RatingConsumer     |
                                                          | (Arbitrum)         |
                                                          | borrowerRatings[]  |
                                                          | getBorrowerLTV()   |
                                                          +---------+----------+
                                                                    |
                                                             read-only/adapter
                                                                    v
                                                          +---------+----------+
                                                          | Aave Adapter /     |
                                                          | Risk Module (v4)   |
                                                          +--------------------+
```

**Message flow: Rating update → Hyperlane → Aave LTV adjustment**
1. Rater calls `RatingSender.sendRating(domain, consumer, abi.encode(borrower, score, timestamp))` with fee quoted via `mailbox.quoteDispatch`.
2. Hyperlane delivers to destination; `Mailbox` on Arbitrum calls `RatingConsumer.handle(origin, sender, message)`.
3. `RatingConsumer` verifies: `msg.sender == mailbox`, origin domain equals `ethereumDomain`, sender equals `authorizedSender`, replay guard via `keccak256(origin, sender, message)`, `score <= 100`, `timestamp` not stale within `maxRatingAge`; then stores rating and emits `RatingReceived`.
4. Consumers read `getBorrowerLTV(borrower)`:
   - score ≥ 80 → 75%
   - 50–79 → 60%
   - < 50 or stale/missing → 40%

**Key components and responsibilities**
- `RatingSender` (Ethereum): role-gated producer, quotes fees, dispatches Hyperlane messages; emits `RatingSent`.
- Hyperlane Mailbox: cross-chain transport layer and message execution.
- `RatingConsumer` (Arbitrum): validates origin/sender, enforces replay/staleness, stores ratings, exposes LTV policy and events.
- Aave Adapter (proposed): contract/hook to read `getBorrowerLTV` and enforce or propose LTV application in Aave.

### B. Hyperlane Configuration Strategy

**ISM recommendation**
- Type: Multisig ISM (sole mechanism), anchored to an Aave-governed validator set

**Validator set size and threshold**
- 7–10 validators, threshold 2/3+1
  - Members: mix of Aave-appointed keys, reputable infra providers, independent auditors
  - Key management: Prefer MPCVault (MetaMask) or a custom KMS backed by HSMs with threshold signing (MPC/TSS), per-operator segregation, strong audit logging, mandatory runbooks and canary signing

**Gas payment strategy**
- Phase 1: user pays at source via `quoteDispatch` + `dispatch` (current code)
- Phase 2: protocol-subsidized via relayer refund/treasury top-up; cap message rate

**Security model justification**
- Mailbox-only entry, strict origin/sender checks, replay protection, staleness window → blocks spoofing, replays, stale manipulation.
- Multisig ISM provides immediate finality with diversified validator set and clear incident response (pause/rotate). Pair with conservative defaults on the consumer.
- Conservative default: missing/stale → LTV 40%.

### C. Aave Integration Path

**How Aave would consume rating data**
- Read-only: adapter queries `RatingConsumer.getBorrowerLTV(borrower)`
- Governance-based: adapter submits bounded updates via `RiskSteward`/`PoolConfigurator`
- Hooks (Aave v4): borrow/collateral hook fetches per-borrower LTV at execution (pilot)

**LTV adjustment mechanism**
- Governance-gated (immediate path): use ratings distribution to inform asset-level LTV updates via governance; conservative
- Automated (v4 hooks/permissioned pool): enforce per-borrower max LTV at borrow/adjust time with bounds and circuit breakers

**Fallback behavior if rating feed fails**
- Treat missing/failing feed as stale → default LTV = 40%
- If ISM/validators degrade: pause updates; keep last-known ratings for window; decay to default after `maxRatingAge`
- On adapter errors: revert to standard Aave risk parameters

### D. Risk Assessment & Mitigation

**Top 3 cross-chain attack vectors**
1. Message forgery / spoofed origin or sender
   - Mitigation: Multisig ISM (M-of-N); mailbox-only entry; origin/sender checks
2. Replay or out-of-order delivery
   - Mitigation: deterministic messageId replay guard, `processedMessages`, timestamp staleness checks, idempotent writes
3. Data poisoning via compromised raters or validator capture
   - Mitigation: `RATER_ROLE` limitation and audits; validator diversity; slashing/offboarding; anomaly monitoring; circuit breaker to default LTV

**Monitoring/alerting recommendations**
- Track `RatingSent`/`RatingReceived`, per-borrower deltas, unusual cadence
- Hyperlane delivery failures, fee drift, agent liveness, ISM quorum health
- Divergence between Ethereum messages and Arbitrum consumer state

### E. Deployment Timeline & Partner Responsibilities

**Phased rollout**
- Phase 0: Local + fork tests (`MockMailbox`) – validate encoding, replay, staleness, LTV policy
- Phase 1: Testnets (Sepolia → Arbitrum Sepolia) – Multisig ISM test config, canary raters, load test, failure drills
- Phase 2: Mainnet guarded – Multisig ISM with tight validator set; whitelist raters; rate-limit; dashboards/alerts live
- Phase 3: Scale-up – expand validator set diversity, rotate keys, add subsidized gas account

**Responsibilities**
- We provide: `RatingSender`/`RatingConsumer`, message format, Multisig ISM templates, monitoring, optional Aave adapter and v4 hook POC
- Aave implements: integration choice (governance vs hooks), Multisig ISM validator governance (keys, thresholds, rotations), operational playbooks and on-call

**Estimated timeline**
- Week 1–2: Testnet deployments, Multisig ISM test config, canary traffic
- Week 3–4: Soak tests, monitoring/alerting, load and failure drills
- Week 5: Mainnet guarded deployment (Multisig ISM), whitelist raters
- Week 6–7: Expand validator set, rotate keys, formalize incident drills, subsidized gas account
- Week 8: v4 hook pilot in test market (optional)

Notes aligned to repo
- `RatingSender`: role-gated `RATER_ROLE`, uses `quoteDispatch`, refunds excess
- `RatingConsumer`: mailbox-only entry, origin/sender checks, replay/staleness protection, LTV policy with conservative defaults



