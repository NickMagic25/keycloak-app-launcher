import { readFile } from 'node:fs/promises';
import { parseConfigYaml } from '../src/config.js';

if (process.argv.length !== 3) {
  console.error('Usage: npm run validate-config -- path/to/config.yaml');
  process.exit(2);
}
try {
  const config = parseConfigYaml(await readFile(process.argv[2], 'utf8'));
  console.log(`Configuration valid: ${config.applications.length} applications.`);
} catch (error) {
  // Do not echo the configuration, which may contain private app metadata.
  console.error(`Configuration invalid: ${error.message}`);
  process.exit(1);
}
