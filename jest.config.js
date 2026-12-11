// UI/component test configuration (task 2.5), established as the new `npm
// test` command. Separate from the backend `node --test` commands (db:verify
// and the ad-hoc `node --test`/`node --import ... --test` invocations for
// src/shared, src/scryfall, src/catalog) — those remain untouched.
//
// Stack: jest-expo (Expo's official Jest preset, pinned to the SDK 57 build
// matching this project's installed `expo` version) + @testing-library/react-native
// for rendering/querying React Native component trees.
module.exports = {
  preset: "jest-expo",
  // Backend logic (src/**) is tested via Node's built-in `node --test`
  // runner (see db:verify and the ad-hoc `node --test`/`node --import ...`
  // commands for src/shared, src/scryfall, src/catalog — tasks 1.2-2.4).
  // Jest only owns UI/component tests under app/.
  testPathIgnorePatterns: ["/node_modules/", "<rootDir>/src/"],
};
