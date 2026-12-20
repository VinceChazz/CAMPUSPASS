import { parseTesseractTsv } from './ocr.service';
describe('Tesseract TSV normalization',()=>{
 it('groups word rows by line and retains per-word confidence values',()=>{
  const rows=[
   'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
   '5\t1\t2\t1\t3\t1\t0\t0\t40\t10\t91.5\tStudent',
   '5\t1\t2\t1\t3\t2\t45\t0\t20\t10\t89\tID:',
   '5\t1\t2\t1\t3\t3\t70\t0\t70\t10\t95\tABC123',
   '5\t1\t2\t1\t4\t1\t0\t20\t30\t10\t80\tName:',
   '5\t1\t2\t1\t4\t2\t35\t20\t55\t10\t85\tAsha',
  ].join('\n');
  const lines=parseTesseractTsv(rows);
  expect(lines).toHaveLength(2);
  expect(lines[0].text).toBe('Student ID: ABC123');
  expect(lines[0].words.map(x=>x.confidence)).toEqual([91.5,89,95]);
 });
});
