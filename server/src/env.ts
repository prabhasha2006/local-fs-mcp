// Imported first, so every other module sees these values.
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
