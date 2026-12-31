import test from 'node:test';
import assert from 'node:assert/strict';
import {
  identityTextContainsBirthDate,
  identityTextMatchesProfileName,
  maskIdNumber,
  missingIdentityMessage,
  namesMatch,
  parseIdentityDate,
  parsePhilippineIdentityText,
} from './identityOcrParsing.mjs';

const fixtures = [
  ['philsys', 'PHILIPPINE IDENTIFICATION CARD\nName: JUAN DELA CRUZ\nDate of Birth: 1990-01-02\nPCN: 1234-5678-9012-3456', '1234-5678-9012-3456'],
  ['drivers_license', "LAND TRANSPORTATION OFFICE\nDRIVER'S LICENSE\nName: JUAN DELA CRUZ\nDate of Birth: 02/01/1990\nLicense No: N01-23-456789", 'N01-23-456789'],
  ['pwd', 'PERSON WITH DISABILITY PWD ID\nName: JUAN DELA CRUZ\nBirth Date: 02 JANUARY 1990\nID No: 1234567', '1234567'],
  ['senior_citizen', 'OFFICE OF SENIOR CITIZENS AFFAIRS OSCA\nSENIOR CITIZEN ID\nName: JUAN DELA CRUZ\nDOB: 1990-01-02\nID No: SC-123456', 'SC-123456'],
  ['solo_parent', 'SOLO PARENT IDENTIFICATION CARD\nName: JUAN DELA CRUZ\nDate of Birth: 1990/01/02\nID No: SP-123456', 'SP-123456'],
  ['passport', 'REPUBLIC OF THE PHILIPPINES PASSPORT\nSurname: DELA CRUZ\nGiven Names: JUAN\nDate of Birth: 02 JAN 1990\nPassport No: P1234567A', 'P1234567A'],
  ['umid_sss_gsis', 'UNIFIED MULTI-PURPOSE ID UMID\nName: JUAN DELA CRUZ\nDate of Birth: 1990-01-02\nCRN: 1234-5678901-2', '1234-5678901-2'],
  ['voters', "COMMISSION ON ELECTIONS\nVOTER'S IDENTIFICATION CARD\nName: JUAN DELA CRUZ\nDate of Birth: 02/01/1990\nID No: 1234-5678", '1234-5678'],
  ['prc', 'PROFESSIONAL REGULATION COMMISSION\nPROFESSIONAL IDENTIFICATION CARD\nName: JUAN DELA CRUZ\nBirth Date: 1990-01-02\nRegistration No: 1234567', '1234567'],
];

for (const [expectedType, text, expectedNumber] of fixtures) {
  test(`detects and extracts ${expectedType}`, () => {
    const result = parsePhilippineIdentityText(text);
    assert.equal(result.supported, true);
    assert.equal(result.idType, expectedType);
    assert.deepEqual(result.missingFields, []);
    assert.equal(result.fields.birthDate, '1990-01-02');
    assert.equal(result.fields.idNumber, expectedNumber);
    assert.equal(namesMatch(result.fields.fullName, { firstName: 'Juan', lastName: 'Dela Cruz' }), true);
  });
}

test('rejects explicitly unsupported IDs', () => {
  const result = parsePhilippineIdentityText(
    'PHILIPPINE POSTAL ID\nName: JUAN DELA CRUZ\nDate of Birth: 1990-01-02\nID No: 1234567',
  );
  assert.equal(result.supported, false);
  assert.equal(result.unsupportedLabel, 'Postal ID');
});

test('reports missing required fields for conditional reverse capture', () => {
  const result = parsePhilippineIdentityText('SOLO PARENT ID\nName: JUAN DELA CRUZ\nID No: SP-123456');
  assert.equal(result.supported, true);
  assert.deepEqual(result.missingFields, ['birthDate']);
});

test('normalizes name order and ignores middle-name differences', () => {
  assert.equal(namesMatch('DELA CRUZ, JUAN MIGUEL', { firstName: 'Juan', lastName: 'Dela Cruz' }), true);
  assert.equal(namesMatch('JUANA DELA CRUZ', { firstName: 'Juan', lastName: 'Dela Cruz' }), false);
});

test('extracts a Philippine driver license with combined multi-column label rows', () => {
  const result = parsePhilippineIdentityText([
    'REPUBLIC OF THE PHILIPPINES',
    'LAND TRANSPORTATION OFFICE',
    "DRIVER'S LICENSE",
    'Last Name First Name Middle Name',
    'DELA CRUZ, JUAN MIGUEL',
    'Nationality Sex Date of Birth Weight (kg) Height (m)',
    'PHL M 1990/01/02 60 1.72',
    'License No. Expiration Date Agency Code',
    'C01-23-456789 2030/01/02 C01',
  ].join('\n'));

  assert.equal(result.idType, 'drivers_license');
  assert.equal(result.fields.fullName, 'DELA CRUZ, JUAN MIGUEL');
  assert.equal(result.fields.birthDate, '1990-01-02');
  assert.equal(result.fields.idNumber, 'C01-23-456789');
  assert.deepEqual(result.missingFields, []);
});
test('extracts a birth date separated from its label by OCR column ordering', () => {
  const result = parsePhilippineIdentityText([
    "DRIVER'S LICENSE",
    'Last Name First Name Middle Name',
    'DELA CRUZ, JUAN MIGUEL',
    'Nationality',
    'Sex',
    'Date of Birth',
    'PHL',
    'M',
    '1990/01/02',
    'License No.',
    'C01-23-456789',
  ].join('\n'));

  assert.equal(result.fields.birthDate, '1990-01-02');
  assert.deepEqual(result.missingFields, []);
});

test('matches exact Step 2 identity values anywhere in noisy OCR text', () => {
  const noisyText = 'Portal text LAST NAME FIRST NAME DELA CRUZ JUAN MIGUEL PHL M 1990 / 01 / 02';
  const profile = { firstName: 'Juan Miguel', lastName: 'Dela Cruz' };
  assert.equal(identityTextMatchesProfileName(noisyText, profile), true);
  assert.equal(identityTextContainsBirthDate(noisyText, '1990-01-02'), true);
  assert.equal(identityTextContainsBirthDate(noisyText, '1991-01-02'), false);
});

test('normalizes common Philippine ID date formats', () => {
  assert.equal(parseIdentityDate('1990/01/02'), '1990-01-02');
  assert.equal(parseIdentityDate('02 JANUARY 1990'), '1990-01-02');
  assert.equal(parseIdentityDate('January 2, 1990'), '1990-01-02');
});

test('masks all but the last four ID digits', () => {
  assert.equal(maskIdNumber('1234-5678-9012'), '********9012');
});

const testHolder = 'Name: SAMPLE PERSON\nDate of Birth: 1990-01-02';
const national = 'PHILIPPINE IDENTIFICATION CARD';
const pcn = '0001-0002-0003-0004';
const goodExamples = [
  ['philsys', national, pcn, pcn],
  ['philsys', 'Phil ID', '0001 0002 0003 0004', pcn],
  ['philsys', 'Pambansang Pagkakakilanlan', '0001 – 0002 — 0003 ‑ 0004', pcn],
  ['philsys', 'PhilSys', 'PCN:\n0001000200030004', pcn],
  ['philsys', 'Republic of the Philippines\nNational ID', 'P C N : 0001 - 0002 - 0003 - 0004', pcn],
  ['philsys', 'Philippine Identification\nCard', 'PhilSys Card Number: ０００１-０００２-０００３-０００４', pcn],
  ['pwd', 'Sample City - PWD ID', 'ID No: PWD-0001', 'PWD-0001'],
  ['senior_citizen', 'Sample City Senior Citizen ID', 'ID No: SC-0001', 'SC-0001'],
  ['solo_parent', 'Sample City Solo Parent Identification Card', 'ID No: SP-0001', 'SP-0001'],
  ['pwd', 'Persons with Disabilities', 'PWD ID No. 00-0000-000-0000001', '00-0000-000-0000001'],
  ['pwd', 'PWD-ID', '00 0000 000 0000001', '00-0000-000-0000001'],
  ['pwd', 'Person with Disability', 'P W D NO.\nPWD-TEST-0001', 'PWD-TEST-0001'],
  ['pwd', 'Taong may Kapansanan', 'Numero ng ID: 0000123', '0000123'],
  ['pwd', 'PWD ID', 'PWD Number: 0000000000000001', '00-0000-000-0000001'],
  ['senior_citizen', 'Office for Senior Citizens Affairs', 'OSCA ID No. 000001', '000001'],
  ['senior_citizen', 'Senior Citizen ID', 'SC-TEST-0001', 'SC-TEST-0001'],
  ['senior_citizen', 'OSCA', 'SC No: 2024-000123', '2024-000123'],
  ['senior_citizen', 'OSCA', 'OSCA No. XX-2024-000123', 'XX-2024-000123'],
  ['pwd', 'P.W.D. I.D.', 'ID No: PWD-000123', 'PWD-000123'],
  ['senior_citizen', 'Senior Citizens Identification Card', 'I.D. # SC - 00001', 'SC-00001'],
  ['solo_parent', 'Solo Parent ID', 'SPIC No. SP-TEST-0001', 'SP-TEST-0001'],
  ['solo_parent', 'Solo Parents Identification Card', 'Solo Parent Reg. No: 000015', '000015'],
  ['solo_parent', 'SPIC', 'SPIC-2024-000123', 'SPIC-2024-000123'],
  ['solo_parent', 'Solo Parent Identification Card', 'ID Number:\nSP-00001', 'SP-00001'],
];

for (const [type, title, identifier, expected] of goodExamples) {
  test('extracts the full ' + type + ' identifier from ' + identifier.replace('\n', ' '), () => {
    const result = parsePhilippineIdentityText([title, identifier, testHolder].join('\n'));
    assert.equal(result.idType, type);
    assert.deepEqual(result.missingFields, []);
    assert.equal(result.fields.idNumber, expected);
    assert.equal(result.fields.fullName, 'SAMPLE PERSON');
    assert.equal(result.fields.birthDate, '1990-01-02');
  });
}

test('uses bilingual holder labels and preserves an exact repeated PCN', () => {
  const result = parsePhilippineIdentityText([
    'PAMBANSANG PAGKAKAKILANLAN / Philippine Identification Card',
    pcn,
    'Apelyido / Last Name', 'MUÑOZ',
    'Mga Pangalan / Given Names: ANA MARIA',
    'Gitnang Apelyido / Middle Name: SANTOS',
    'Petsa ng Kapanganakan / Date of Birth: 02 Enero 1990',
  ].join('\n'), 'PCN: 0001000200030004');
  assert.equal(result.fields.fullName, 'ANA MARIA MUÑOZ');
  assert.equal(result.fields.birthDate, '1990-01-02');
  assert.equal(result.fields.idNumber, pcn);
  assert.equal(maskIdNumber(result.fields.idNumber), '************0004');
  assert.deepEqual(result.missingFields, []);
});

test('reads a senior card with a holder on the front and birthdate ahead of emergency contacts on the back', () => {
  const front = 'OFFICE FOR SENIOR CITIZENS AFFAIRS\nOSCA No. SC-0001\nSAMPLE PERSON';
  const back = 'Date of Birth (Petsa ng Kapanganakan)\n1950 / 02 / 10\nEmergency Contact\nName: OTHER PERSON\nID No: 456789';
  const result = parsePhilippineIdentityText(front, back, { firstName: 'Sample', lastName: 'Person' });
  assert.deepEqual(result.fields, { fullName: 'SAMPLE PERSON', birthDate: '1950-02-10', idNumber: 'SC-0001' });
});

test('ignores dependent birthdates and ID numbers on a Solo Parent card', () => {
  const result = parsePhilippineIdentityText(
    'SPIC\nSPIC No. SP-0001\nBuong Pangalan: SAMPLE PERSON',
    'Araw ng Kapanganakan: Enero 2, 1990\nDEPENDENTS\nName: OTHER PERSON\nDOB: 2018-02-02\nID No: 123456',
  );
  assert.deepEqual(result.fields, { fullName: 'SAMPLE PERSON', birthDate: '1990-01-02', idNumber: 'SP-0001' });
});

test('keeps IDs independent of the selected beneficiary sector', () => {
  for (const primarySector of ['pwd', 'senior_citizen', 'solo_parent']) {
    for (const [expectedType, text] of fixtures) {
      const result = parsePhilippineIdentityText(text, '', { primarySector });
      assert.equal(result.idType, expectedType);
      assert.deepEqual(result.missingFields, []);
    }
  }
});

const rejectedNumbers = [
  [national, '0001-0002-0003-000'],
  [national, 'PCN: 0001-0002-0003'],
  [national, 'PCN: 0001-0002-0003-00044'],
  [national, '0001-0002-O003-0004'],
  [national, '0001000200030004'],
  [national, 'Reference No.\n' + pcn],
  [national, 'Bank Account: ' + pcn],
  [national, 'Debit Account\nCard No: ' + pcn],
  ['Senior Citizen ID', 'SCAM-2024-1234'],
  ['PWD ID', 'ID No: SP-2024-0001'],
  ['Senior Citizen ID', 'ID No: PWD-2024-0001'],
  ['Solo Parent ID', 'ID No: SC-2024-0001'],
  ['PWD ID', 'ID No: PCN-2024-0001'],
  ['Senior Citizen ID', 'Contact Person\nName: OTHER PERSON\nID No: 000001'],
  [national, 'Transaction ID No: ' + pcn],
  [national, 'PSN: 0001-0002-0003'],
  [national, pcn + '\nPCN: 0001-0002-0003-0005'],
  ['PWD ID', 'PWD ID No: 00-0000-000-000001'],
  ['PWD ID', 'PWD ID No: 00-0000-000-000000O'],
  ['PWD ID', 'TIN: 0000123\nGuardian\nID No. 1234567'],
  ['PWD ID', 'PWD No: 000001\nID No: 000002'],
  ['Senior Citizen ID', 'OSCA No. SC-123'],
  ['Senior Citizen ID', 'Contact No. 09123456789\nEmergency contact\nID No: 1234567'],
  ['Senior Citizen ID', 'OSCA No. SC-0001\nSC No. SC-0002'],
  ['Solo Parent ID', 'SPIC No: SP-00'],
  ['Solo Parent ID', 'SPIC No: SP-0001\nSPIC No: SP-0002'],
  ['Solo Parent ID', 'ID No: 2020-01-02\nDependents\nID No. 000001'],
];

for (const [index, [title, lines]] of rejectedNumbers.entries()) {
  test('rejects incomplete, conflicting or unrelated numbers on ' + title + ' case ' + (index + 1), () => {
    const result = parsePhilippineIdentityText([title, testHolder, lines].join('\n'));
    assert.equal(result.supported, true);
    assert.equal(result.fields.idNumber, '');
    assert.deepEqual(result.missingFields, ['idNumber']);
  });
}

test('does not join number fragments, labels or unclassified bare numbers across sides', () => {
  const header = national + '\n' + testHolder + '\n';
  for (const [front, back] of [['0001-0002-', '0003-0004'], ['PCN:', pcn], ['', pcn]]) {
    assert.deepEqual(parsePhilippineIdentityText(header + front, back).missingFields, ['idNumber']);
  }
  assert.deepEqual(parsePhilippineIdentityText(header + pcn, 'PCN: 0001-0002-0003-0005').missingFields, ['idNumber']);
  assert.deepEqual(parsePhilippineIdentityText(header + pcn, '0001-0002-0003-0005').missingFields, ['idNumber']);
});

test('rejects missing, excluded or contradictory document classifications', () => {
  for (const heading of ['Reference', 'Bank Statement', 'Employee ID', 'Employee ID\nSector: Senior Citizen', 'Employee ID\nSector: Person with Disability', 'Barangay I.D.\nPhilID', 'Barangay ID', 'Postal ID', 'Certificate of Residency']) {
    assert.equal(parsePhilippineIdentityText([heading, testHolder, pcn].join('\n')).supported, false);
  }
  for (const other of ['PWD ID', 'OSCA', 'Solo Parent ID', 'Postal ID', 'PASSPORT']) {
    assert.equal(parsePhilippineIdentityText(national + '\n' + pcn, other + '\n' + testHolder).supported, false);
  }
});

test('holder details are mandatory for each profile even if another person matches Step 2', () => {
  const profile = { firstName: 'Sample', lastName: 'Person', birthDate: '1990-01-02' };
  for (const [title, number] of [[national, pcn], ['PWD ID', 'PWD-0001'], ['OSCA', 'SC-0001'], ['SPIC', 'SP-0001']]) {
    const result = parsePhilippineIdentityText(title + '\n' + number, 'Guardian\n' + testHolder, profile);
    assert.equal(result.holderOnly, true);
    assert.deepEqual(result.missingFields, ['fullName', 'birthDate']);
    const conflict = parsePhilippineIdentityText(title + '\n' + number + '\n' + testHolder, 'DOB: 2000-01-01', profile);
    assert.deepEqual(conflict.missingFields, ['birthDate']);
  }
});

test('does not use a secondary contact as the holder', () => {
  for (const label of ['Contact Person', 'Name of Mother', "Father's Name"]) {
    const result = parsePhilippineIdentityText('PWD ID\nPWD-0001', label + ': SAMPLE PERSON\nDOB: 1990-01-02');
    assert.deepEqual(result.missingFields, ['fullName', 'birthDate']);
  }
});

test('does not substitute expiry or registration dates for a missing birthdate', () => {
  const result = parsePhilippineIdentityText('PWD ID\nNo. of card\nPWD-0001\nName: SAMPLE PERSON\nDOB:\nDate Issued: 2020/01/01');
  assert.deepEqual(result.missingFields, ['birthDate']);
});

test('missing-field guidance names the information and does not blame photo quality', () => {
  const number = missingIdentityMessage(parsePhilippineIdentityText(national + '\n' + testHolder));
  assert.match(number, /ID number/);
  assert.match(number, /four groups/);
  const fields = missingIdentityMessage(parsePhilippineIdentityText('Solo Parent ID'));
  assert.match(fields, /full name/);
  assert.match(fields, /date of birth/);
  assert.doesNotMatch(number + fields, /idNumber|fullName|birthDate|retake|blurry/i);
});

test('an explicit name mismatch survives incidental profile mentions and a different holder on the back', () => {
  const profile = { firstName: 'Sample', lastName: 'Person' };
  const front = 'Senior Citizen ID\nID No. SC-00001\nName: DIFFERENT HOLDER\nDOB: 1950-01-02\nSAMPLE PERSON';
  const result = parsePhilippineIdentityText(front, '', profile);
  assert.equal(result.fields.fullName, 'DIFFERENT HOLDER');
  assert.equal(namesMatch(result.fields.fullName, profile), false);
  const mixed = parsePhilippineIdentityText(front, 'Name: SAMPLE PERSON', profile);
  assert.deepEqual(mixed.missingFields, ['fullName']);
});

// Passport and LTO documents. Reuse the same negative controls for each
// profile, keeping the original regression fixtures above intact.
const bilingualHolder = [
  'Apelyido / Surname: PERSON',
  'Mga Pangalan / Given Names', 'SAMPLE',
  'Petsa ng Kapanganakan / Date of Birth: 02 Enero 1990',
].join('\n');
const applicant = { firstName: 'Sample', lastName: 'Person', birthDate: '1990-01-02' };

function checkProfile(type, title, examples, invalid, publicType = type) {
  for (const [i, [printed, expected]] of examples.entries()) {
    test(type + ' reads layout ' + (i + 1) + ' in all sectors', () => {
      for (const primarySector of ['pwd', 'senior_citizen', 'solo_parent']) {
        const result = parsePhilippineIdentityText(
          [title, printed, bilingualHolder].join('\n'),
          'Date Issued: 2023-01-01\nEmergency Contact\nName: OTHER PERSON\nDOB: 2011-01-01',
          { ...applicant, primarySector },
        );
        assert.equal(result.idType, publicType);
        assert.equal(result.documentProfile, type);
        assert.equal(result.holderOnly, true);
        assert.deepEqual(result.missingFields, []);
        assert.equal(result.fields.idNumber, expected);
        assert.equal(result.fields.fullName, 'SAMPLE PERSON');
        assert.equal(result.fields.birthDate, applicant.birthDate);
        assert.equal(namesMatch(result.fields.fullName, applicant), true);
      }
    });
  }

  for (const [i, bad] of invalid.entries()) {
    test(type + ' rejects missing, incomplete or unrelated identifier ' + (i + 1), () => {
      const result = parsePhilippineIdentityText([title, testHolder, bad].join('\n'));
      assert.equal(result.fields.idNumber, '');
      assert.deepEqual(result.missingFields, ['idNumber']);
    });
  }

  const [first, second] = examples;
  const front = title + '\n' + first[0];
  test(type + ' distinguishes matching and conflicting numbers on opposite sides', () => {
    const image = front + '\n' + testHolder;
    assert.equal(parsePhilippineIdentityText(image, first[0]).fields.idNumber, first[1]);
    assert.deepEqual(parsePhilippineIdentityText(image, second[0]).missingFields, ['idNumber']);
    assert.equal(parsePhilippineIdentityText(image, national + '\n' + pcn).supported, false);
  });

  test(type + ' requires holder evidence and ignores other people, issuance and expiry dates', () => {
    const other = 'Representative\n' + testHolder;
    const result = parsePhilippineIdentityText(front + '\nDate Issued: 1990-01-02\nExpiry Date: 2029-01-02', other, applicant);
    assert.deepEqual(result.missingFields, ['fullName', 'birthDate']);
    const split = parsePhilippineIdentityText(front + '\nName: SAMPLE PERSON', 'DOB: 02/01/1990\nContact Person\n' + second[0]);
    assert.deepEqual(split.missingFields, []);
    assert.equal(split.fields.birthDate, applicant.birthDate);
    assert.equal(split.fields.idNumber, first[1]);
  });

  test(type + ' keeps mismatching holder data even when the expected profile appears elsewhere', () => {
    const result = parsePhilippineIdentityText(
      front + '\nName: DIFFERENT PERSON\nDOB: 1980-01-01\nAddress: SAMPLE PERSON\nDate Issued: 1990-01-02',
      'Dependents\n' + testHolder, applicant,
    );
    assert.equal(result.fields.fullName, 'DIFFERENT PERSON');
    assert.equal(namesMatch(result.fields.fullName, applicant), false);
    assert.equal(result.fields.birthDate, '1980-01-01');
    const conflict = parsePhilippineIdentityText(front + '\n' + testHolder, 'Name: OTHER PERSON\nDOB: 1980-01-01');
    assert.deepEqual(conflict.missingFields, ['fullName', 'birthDate']);
  });
}

const passportTitle = 'REPUBLIKA NG PILIPINAS\nPASAPORTE / PASSPORT';
checkProfile('passport', passportTitle, [
  ['Passport No: P0000001A', 'P0000001A'],
  ['Blg. ng Pasaporte / Passport No.\nEB 0000002', 'EB0000002'],
  ['Pasaporte Blg. : P ００００００３ B', 'P0000003B'],
], [
  'Passport No: P000001A', 'Passport No: P00000001A', 'Passport No: P00000O1A',
  'Reference No: P0000001A', 'Date of Issue: 2020-02-01', 'ID No: P0000001A',
]);

const td3 = 'P<PHLPERSON<<SAMPLE<<<<<<<<<<<<<<<<<<<<<<<<<\nP0000001A8PHL9001022M3001019<<<<<<<<<<<<<<00';
test('TD3 corroborates the printed birthdate and supplies a checked passport number on the same side', () => {
  const result = parsePhilippineIdentityText(testHolder + '\n' + td3);
  assert.equal(result.idType, 'passport');
  assert.equal(result.fields.idNumber, 'P0000001A');
  assert.equal(result.fields.birthDate, applicant.birthDate);
  assert.deepEqual(result.missingFields, []);
  assert.deepEqual(parsePhilippineIdentityText('Name: SAMPLE PERSON\n' + td3).missingFields, ['birthDate']);
  assert.deepEqual(parsePhilippineIdentityText('Name: SAMPLE PERSON\nDOB: 1989-01-01\n' + td3).missingFields, ['birthDate']);
});

test('TD3 rejects an invalid check digit or disagreement with a visible passport number', () => {
  for (const text of [td3.replace('A8PHL', 'A9PHL'), td3.replace('9001022', '9001023'), 'Passport No: P0000002A\n' + td3]) {
    assert.deepEqual(parsePhilippineIdentityText(testHolder + '\n' + text).missingFields, ['idNumber']);
  }
  const [first, second] = td3.split('\n');
  assert.equal(parsePhilippineIdentityText(first + '\n' + testHolder, second).fields.idNumber, '');
});

test('a generic foreign passport or an LTO transaction receipt does not establish the document type', () => {
  assert.equal(parsePhilippineIdentityText('PASSPORT\nPassport No: P0000001A\n' + testHolder).supported, false);
  assert.equal(parsePhilippineIdentityText('LTO OFFICIAL RECEIPT\nReference: N01-23-000001\n' + testHolder).supported, false);
});

checkProfile('drivers_license', 'NON-PROFESSIONAL DRIVER’S LICENSE', [
  ['License No: N01-23-000001', 'N01-23-000001'],
  ['DL NUMBER\nC 02 – 24 - 000002', 'C02-24-000002'],
  ['Bilang ng Lisensya: A0123000003', 'A01-23-000003'],
  ['X01-20-000004', 'X01-20-000004'],
], [
  'License No: C01-23-00000', 'License No: C01-23-0000000', 'License No: 001-23-000001',
  'Agency Code: C01', 'Reference No.\nC01-23-000001', 'DL No: C01-23-00000O',
]);

test('LTO column reading cannot borrow the expiry date as DOB', () => {
  const result = parsePhilippineIdentityText([
    'Lisensya sa Pagmamaneho', 'Last Name, First Name, Middle Name', 'PERSON, SAMPLE TEST',
    'Date of Birth', 'License No. Expiration Date Agency Code', 'A01-23-000000 2030/01/02 A01',
  ].join('\n'));
  assert.equal(result.fields.fullName, 'PERSON, SAMPLE TEST');
  assert.equal(result.fields.idNumber, 'A01-23-000000');
  assert.deepEqual(result.missingFields, ['birthDate']);
});

// UMID, legacy SS and GSIS identity cards share a public API category.
const socialType = 'umid_sss_gsis';
checkProfile('umid', 'SOCIAL SECURITY SYSTEM\nUNIFIED MULTI PURPOSE IDENTIFICATION CARD', [
  ['CRN: 0001-0000002-3', '0001-0000002-3'],
  ['Common Reference Number:\n000200000034', '0002-0000003-4'],
  ['C.R.N. ０００３ – 0000004 - 5', '0003-0000004-5'],
  ['0004-0000005-6', '0004-0000005-6'],
], [
  'CRN: 0001-0000002', 'CRN: 0001-0000002-34', 'SS No: 00-0000001-2',
  'Account No.\n0001-0000002-3', 'CRN: 0001-00O0002-3', 'Card No: 000100000023',
], socialType);

checkProfile('sss', 'SOCIAL SECURITY SYSTEM\nSSS ID', [
  ['SS No. 00-0000001-2', '00-0000001-2'],
  ['SSS Number\n0100000023', '01-0000002-3'],
  ['Numero ng SSS: 02 0000003 4', '02-0000003-4'],
  ['03-0000004-5', '03-0000004-5'],
], [
  'SS No: 01-0000001', 'SSS No: 00-0000001-23', 'CRN: 0001-0000002-3',
  'Loan Reference\n00-0000001-2', 'SS No: 00-000000I-2', 'Mobile: 09123456789',
], socialType);

checkProfile('gsis', 'GOVERNMENT SERVICE INSURANCE SYSTEM\nGSIS eCard', [
  ['GSIS ID No. 00000000001', '00000000001'],
  ['GSIS Number:\n0000 0000 002', '00000000002'],
  ['Bilang ng GSIS ID: ００００００００００３', '00000000003'],
], [
  'Business Partner No. 0000000001', 'GSIS ID No: 0000000001', 'GSIS ID No: 000000000001',
  'ATM Card No: 00000000001', 'Phone: 09123456789', 'CRN: 0001-0000002-3',
], socialType);

test('an agency logo on a UMID does not redirect extraction to an SS, BP or bank number', () => {
  const result = parsePhilippineIdentityText([
    'GSIS', 'UNIFIED MULTI-PURPOSE ID', 'CRN: 0001-0000002-3', 'SS No. 00-0000001-2',
    'BP No: 0000000001', 'ATM Card No. 0000000000000001', 'Apelyido: PERSON',
    'Pangalan / Given Name: SAMPLE', 'Sex: F Date of Birth: 1990/01/02',
  ].join('\n'));
  assert.equal(result.documentProfile, 'umid');
  assert.equal(result.idType, socialType);
  assert.equal(result.fields.idNumber, '0001-0000002-3');
  assert.equal(result.fields.fullName, 'SAMPLE PERSON');
  assert.equal(result.fields.birthDate, '1990-01-02');
});

test('mixed agency ID titles and non-card forms are rejected', () => {
  for (const titles of [
    'SSS ID\nGSIS ID', 'UMID\nSSS ID', 'GSIS eCard\nUMID',
    'SOCIAL SECURITY SYSTEM\nPERSONAL RECORD', 'GSIS\nSTATEMENT OF ACCOUNT',
    'SSS ID\nAPPLICATION FORM', 'SS Number: 00-0000001-2',
  ]) {
    assert.equal(parsePhilippineIdentityText(titles + '\n' + testHolder).supported, false);
  }
});

// COMELEC voter cards and PRC professional identification cards.
checkProfile('voters', "COMMISSION ON ELECTIONS\nVOTER'S IDENTIFICATION CARD", [
  ['VIN: 0001-0002A-A0290SXP', '0001-0002A-A0290SXP'],
  ['Voter’s ID Number\n0002 0003B A0290SXP', '0002-0003B-A0290SXP'],
  ['V.I.N. 0003 – 0004C -\nA0290SXP', '0003-0004C-A0290SXP'],
  ['Numero ng Botante: 00040005DA0290SXP', '0004-0005D-A0290SXP'],
  ['ID No: 0001-0002', '0001-0002'],
], [
  'VIN: 0001-0002', 'Precinct No: 0002A', 'VIN: 0001-0002A-A0290SX',
  'VIN: 0001-0002A-M0290SXP', 'VIN: 0001-0002A-A3290SXP', 'Reference No.\n0001-0002A-A0290SXP',
]);

checkProfile('prc', 'PROFESSIONAL REGULATION COMMISSION\nPROFESSIONAL IDENTIFICATION CARD', [
  ['Registration No: 0000001', '0000001'],
  ['Reg. No.\n000 0002', '0000002'],
  ['License Number: ００００００３', '0000003'],
  ['Bilang ng Rehistro: 0000004', '0000004'],
], [
  'Registration No: 000001', 'Registration No: 00000001', 'Registration No: 00000O1',
  'Registration Date: 2020-01-01', 'Serial Number: 0000001', 'Control No: 0000001',
  'Valid until: 2029-01-01', 'ID No: 0000001',
]);

test('a Filipino voter card separates the holder, VIN and precinct', () => {
  const result = parsePhilippineIdentityText([
    'KOMISYON SA MGA HALALAN', 'Pangalan ng Botante: SAMPLE PERSON', 'Precinct No: 0002A',
    'VIN: 0001-0002A-A0290SXP', 'Petsa ng Kapanganakan: Enero 2, 1990',
  ].join('\n'));
  assert.equal(result.idType, 'voters');
  assert.deepEqual(result.fields, { fullName: 'SAMPLE PERSON', birthDate: '1990-01-02', idNumber: '0001-0002A-A0290SXP' });
});

test('PRC columns separate the registration number and dates from the required birthdate', () => {
  const front = 'PRC ID\nName: SAMPLE PERSON\nRegistration No. Registration Date Valid Until\n0000001 01/01/2020 01/01/2026';
  const result = parsePhilippineIdentityText(front);
  assert.equal(result.fields.idNumber, '0000001');
  assert.deepEqual(result.missingFields, ['birthDate']);
  assert.deepEqual(parsePhilippineIdentityText(front, 'DATE OF BIRTH\n1990/01/02').missingFields, []);
});

test('a number label and value must not bridge images, including wrapped numbers', () => {
  for (const [title, label, number] of [
    [passportTitle, 'Passport No:', 'P0000001A'],
    ["DRIVER'S LICENSE", 'DL No: A01-23-', '000001'],
    ['UMID', 'CRN: 0001-', '0000002-3'],
    ['SSS ID', 'SS No:', '0000000012'],
    ['GSIS ID', 'GSIS No:', '00000000001'],
    ['Voter’s ID', 'VIN: 0001-0002A-', 'A0290SXP'],
    ['PRC ID', 'Reg No:', '0000001'],
  ]) {
    const result = parsePhilippineIdentityText([title, testHolder, label].join('\n'), number);
    assert.deepEqual(result.missingFields, ['idNumber']);
  }
});

test('agency references, certificates and out-of-scope cards cannot authorize an ID', () => {
  for (const title of [
    "COMELEC\nVoter's Certification", 'PRC ID\nCertificate of Registration',
    'PRC contact desk', 'COMELEC office', 'TIN ID\nSSS ID', 'PhilHealth ID\nUMID',
    'Postal ID\nPRC ID', 'Barangay ID\nVoter’s ID',
  ]) {
    assert.equal(parsePhilippineIdentityText(title + '\nRegistration No: 0000001\n' + testHolder).supported, false);
  }
});

test('an unlabelled profile name from an address or issuer is not the cardholder', () => {
  for (const label of ['Address:', 'Tirahan', 'Place of Birth', 'Authorized Signatory', 'Pangalan ng Ina']) {
    const front = 'SSS ID\nSS No: 00-0000001-2\nDOB: 1990-01-02\n' + label + '\nSAMPLE PERSON';
    const result = parsePhilippineIdentityText(front, '', applicant);
    assert.deepEqual(result.missingFields, ['fullName']);
  }
});

test('an identifier-shaped value under a different field cannot establish the number', () => {
  for (const lines of [
    'SSS ID\nCRN:\n00-0000001-2',
    'UMID\nBusiness Partner No.\n0001-0000002-3',
    "DRIVER'S LICENSE\nEmployer No:\nA01-23-000001",
    'Voter’s ID\nPrecinct No.\n0001-0002A-A0290SXP',
  ]) {
    assert.deepEqual(parsePhilippineIdentityText(lines + '\n' + testHolder).missingFields, ['idNumber']);
  }
  assert.deepEqual(parsePhilippineIdentityText('Voter’s ID\n' + testHolder, 'ID No: 0001-0002').missingFields, ['idNumber']);
});

test('a complete passport machine-readable name cannot contradict the printed name', () => {
  const result = parsePhilippineIdentityText(testHolder + '\n' + td3.replace('PERSON', 'OTHERS'));
  assert.deepEqual(result.missingFields, ['fullName']);
});

test('explicit birthdate column order takes priority over an ambiguous applicant date', () => {
  const front = 'PRC ID\nRegistration No: 0000001\nLast Name First Name Middle Name\nPERSON, SAMPLE EXAMPLE\n';
  for (const [printed, expected] of [
    ['DOB (MM/DD/YYYY): 01/02/1990', '1990-01-02'],
    ['Date of Birth (DD/MM/YYYY)\n01/02/1990', '1990-02-01'],
    ['Birthdate YYYY-MM-DD: 1990 - 01 - 02', '1990-01-02'],
    ['Date of Birth (MM/DD/YYYY) 13/02/1990', ''],
    ['DOB (DD/MM/YYYY): 31/02/1990', ''],
    ['DOB:\nValidity: 1990/01/02', ''],
  ]) {
    const result = parsePhilippineIdentityText(front + printed, '', applicant);
    assert.equal(result.fields.birthDate, expected);
    assert.equal(result.fields.fullName, 'PERSON, SAMPLE EXAMPLE');
  }
});
