// Manuelle Sicherung: npm run sicherung
import { sichereDatenbank } from '../server/sicherung.js';
console.log('Gesichert nach:', sichereDatenbank());
