import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSocialCaption } from '../src/captionSanitizer.js';

test('sanitizeSocialCaption menghapus emoji, bendera, dan memaksa lowercase', () => {
  assert.equal(
    sanitizeSocialCaption('Kocak Banget Dah 🔥😂🇮🇩 #Gaming #FYP'),
    'kocak banget dah\n#gaming #fyp',
  );
});

test('sanitizeSocialCaption menghapus emoticon ASCII/Kaomoji tanpa merusak teks atau hashtag', () => {
  assert.equal(
    sanitizeSocialCaption('Bikin ngakak parah :D xD <3 #clips'),
    'bikin ngakak parah\n#clips',
  );
});

test('sanitizeSocialCaption menjaga teks bersih, menormalkan spasi, dan aman untuk null/kosong', () => {
  assert.equal(sanitizeSocialCaption('Ini   teks   bersih  #fyp'), 'ini teks bersih\n#fyp');
  assert.equal(sanitizeSocialCaption(''), '');
  assert.equal(sanitizeSocialCaption(null), '');
  assert.equal(sanitizeSocialCaption(undefined), '');
});

test('sanitizeSocialCaption menyisipkan sc: yt <channelName>, hapus duplikat sc/source, dan potong body <= 80 char', () => {
  const out = sanitizeSocialCaption(
    'bang windah niatnya ngebantah malah kena skakmat google sc: yt windah lama #gtavicecity #gaming',
    { channelName: 'Windah Basudara' },
  );
  assert.equal(
    out,
    'bang windah niatnya ngebantah malah kena skakmat google\nsc: yt windah basudara\n#windahbasudara #gtavicecity #gaming',
  );

  const noChannel = sanitizeSocialCaption('momen lucu banget\nsource: yt channel lain\n#clips', { channelName: '' });
  assert.equal(noChannel, 'momen lucu banget\n#clips');

  const longBody = 'kata '.repeat(30) + '#fyp';
  const truncated = sanitizeSocialCaption(longBody, { channelName: 'Tester', maxBodyChars: 80 });
  const [bodyLine, scLine] = truncated.split('\n');
  assert.ok(bodyLine.length <= 80);
  assert.equal(scLine, 'sc: yt tester');
});
