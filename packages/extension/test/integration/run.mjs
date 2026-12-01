import { launchTests } from "./launch.mjs";

try {
  await launchTests();
  console.log("Integration tests passed.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
