process.argv.push('--production', '--cpanel');
import('./backend/server.mjs').catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
