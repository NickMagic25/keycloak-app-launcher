import Keycloak from 'keycloak-js';
import { startLauncher } from './app.js';

void startLauncher({ createAdapter: (config) => new Keycloak(config) });
