// Finds the license of copied code: the skill folder's own LICENSE file first, then the repo's, then the
// license line in SKILL.md. Only the allow list in config.js is accepted. AlterWords Licensed never replaces
// this license: copied code keeps its author's license and credit.

const LICENSE_FILE = /^(LICEN[CS]E|COPYING)(\.(md|txt|rst))?$/i;

const TESTS = [
  ['Apache-2.0', /Apache License,?\s+Version 2\.0/i],
  ['MPL-2.0', /Mozilla Public License,?\s+(Version|v\.?)\s*2\.0/i],
  ['CC-BY-4.0', /Creative Commons\s+Attribution 4\.0 International/i],
  ['MIT', /Permission is hereby granted, free of charge, to any person obtaining a copy/i],
  ['BSD-3-Clause', /Redistribution and use in source and binary forms[\s\S]{0,1200}Neither the name/i],
  ['BSD-2-Clause', /Redistribution and use in source and binary forms/i],
];

// Text that makes a file NOT the plain license (a CC BY-SA, NC or ND, or a GPL) wins over the tests above.
const NOT_ALLOWED = /(ShareAlike|NonCommercial|NoDerivatives|GNU (Affero |Lesser )?General Public License)/i;

function detectText(text) {
  const t = String(text || '').slice(0, 20000);
  if (NOT_ALLOWED.test(t)) return { spdx: '', reason: 'a license that is not on the allow list (GPL, or a ShareAlike, NonCommercial or NoDerivatives license)' };
  for (const [spdx, re] of TESTS) if (re.test(t)) return { spdx, reason: '' };
  return { spdx: '', reason: 'a license file we could not recognise' };
}

// files: { relPath: string } for one folder. Returns { spdx, file } or { spdx: '', reason }.
function findIn(texts) {
  const name = Object.keys(texts).find((p) => !p.includes('/') && LICENSE_FILE.test(p));
  if (!name) return null;
  return { ...detectText(texts[name]), file: name };
}

module.exports = { detectText, findIn, LICENSE_FILE };
