import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSocialCaption } from '../src/captionSanitizer.js';

test('sanitizeSocialCaption menghapus emoji, bendera, dan memaksa lowercase', () => {
  assert.equal(
    sanitizeSocialCaption('Kocak Banget Dah 🔥😂🇮🇩 #Gaming #FYP'),
    'kocak banget dah #gaming #fyp',
  );
});

test('sanitizeSocialCaption menghapus emoticon ASCII/Kaomoji tanpa merusak teks atau hashtag', () => {
  assert.equal(
    sanitizeSocialCaption('Bikin ngakak parah :D xD <3 #clips'),
    'bikin ngakak parah #clips',
  );
});

test('sanitizeSocialCaption menjaga teks bersih, menormalkan spasi, dan aman untuk null/kosong', () => {
  assert.equal(sanitizeSocialCaption('Ini   teks   bersih  #fyp'), 'ini teks bersih #fyp');
  assert.equal(sanitizeSocialCaption(''), '');
  assert.equal(sanitizeSocialCaption(null), '');
  assert.equal(sanitizeSocialCaption(undefined), '');
});
