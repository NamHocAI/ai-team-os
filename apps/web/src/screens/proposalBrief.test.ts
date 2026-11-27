import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inferProposalBrief } from './proposalBrief.js';
import { createSystemExamples } from '../uiCopy.js';

test('a broad goal leaves the input, output and approval open', () => {
  assert.deepEqual(inferProposalBrief('Tự động hóa công việc bán hàng từ thứ Hai đến thứ Sáu.'), {});
});

test('explicit details only skip the questions they answer', () => {
  assert.deepEqual(inferProposalBrief('Đầu vào: tệp tại https://example.com/source.xlsx. Lập bảng tổng hợp hàng tuần.'), {
    input: 'tệp tại https://example.com/source.xlsx',
  });
});

test('clear details in natural Vietnamese can answer all three questions', () => {
  assert.deepEqual(inferProposalBrief('Tổng hợp từ file Excel thành báo cáo tuần. Tôi duyệt bản nháp trước khi gửi.'), {
    input: 'file Excel',
    output: 'báo cáo tuần',
    approval: 'bản nháp trước khi gửi',
  });
});

test('both templates supply all three details', () => {
  for (const example of createSystemExamples) {
    assert.equal(Object.keys(inferProposalBrief(example.prompt)).length, 3, example.label);
  }
});
