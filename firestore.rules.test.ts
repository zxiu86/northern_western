import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rulesText = fs.readFileSync('firestore.rules', 'utf-8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf-8'));

test('firestore.rules enforces Eight Pillars security structure and zero blanket reads/writes', () => {
  assert.match(rulesText, /rules_version = '2';/);
  assert.match(rulesText, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /request\.auth\.token\.email == 'alsaid66900@gmail\.com'/);
  assert.match(rulesText, /isValidId\(/);
  assert.match(rulesText, /isValidPopulationGroup\(/);
  assert.match(rulesText, /isValidResidentHouse\(/);
  assert.match(rulesText, /existsAfter\(\/databases\/\$\(database\)\/documents\/population_groups\//);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(/);
  assert.equal(/allow\s+(read|list)\s*:\s*if\s+(true|isSignedIn\(\))\s*;/.test(rulesText), false);
});

test('firebase-blueprint.json maxLength and pattern match firestore.rules guards (Validation Synchronicity)', () => {
  const groupProps = blueprint.entities.PopulationGroup.properties;
  const houseProps = blueprint.entities.ResidentHouse.properties;

  assert.equal(groupProps.groupId.maxLength, 128);
  assert.equal(groupProps.groupName.maxLength, 120);
  assert.equal(houseProps.username.maxLength, 80);
  assert.equal(houseProps.displayName.maxLength, 100);
  assert.match(rulesText, /data\.groupName\.size\(\) <= 120/);
  assert.match(rulesText, /data\.username\.size\(\) <= 80/);
  assert.match(rulesText, /data\.displayName\.size\(\) <= 100/);
  assert.match(rulesText, /data\.slotId\.size\(\) <= 128/);
  assert.equal(/neighborhood/.test(rulesText), false);
});
