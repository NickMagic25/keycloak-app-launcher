import { parseDocument } from 'yaml';
import { validateConfig } from './logic.js';

export function parseConfigYaml(source) {
  if (typeof source !== 'string' || source.length > 262_144) throw new Error('Invalid YAML configuration');
  const document = parseDocument(source, {
    version: '1.2', schema: 'core', strict: true, uniqueKeys: true,
    stringKeys: true, prettyErrors: false, logLevel: 'error',
  });
  if (document.errors.length || document.warnings.length || document.directives.yaml.version !== '1.2') {
    throw new Error('Invalid YAML configuration');
  }
  // This disallows all aliases, including aliases in unused metadata, before
  // validation or rendering can observe the resulting object.
  return validateConfig(document.toJS({ maxAliasCount: 0 }));
}
