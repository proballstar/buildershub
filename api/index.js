// Vercel previews only: the demo on a temporary database that resets often.
// Real use needs a server with a persistent disk (see README).
process.env.DEMO = '1';
const { createApp } = require('../server/index');

module.exports = createApp('/tmp/demo.sqlite', { demo: true }).app;
