// App entry point: exports the UI Kit resolver and the action handlers
// referenced by the manifest (`function` modules).
export { handler } from './resolvers/index.js';
export { getReleaseConfidence } from './actions.js';
