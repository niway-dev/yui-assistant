/**
 * Stops a script that needs Bun's built-in `lint`, `fmt` and `check` when an older Bun runs it.
 *
 * Those commands exist since Bun 1.5. Before that, `bun lint` is short for `bun run lint`, so
 * the root `lint` script would start itself again without end. Every script that calls one of
 * them at the root runs this first.
 */
const REQUIRED = ">=1.5.0";

if (!Bun.semver.satisfies(Bun.version, REQUIRED)) {
  console.error(
    `This repository needs Bun ${REQUIRED} and this is ${Bun.version}. Run \`bun upgrade\` and try again.`,
  );
  process.exit(1);
}
