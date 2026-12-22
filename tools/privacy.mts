import { readFileSync, writeFileSync } from 'node:fs';
import { policy } from './package.mts';

writeFileSync('PRIVACY.md',policy(readFileSync('assets/privacy.html','utf8')));
