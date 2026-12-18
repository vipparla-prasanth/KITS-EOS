import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Assessment UI Schedule Preservation Guards (Bug 1)', () => {
  const adminSrcDir = path.resolve(__dirname, '../..');

  it('never uses timezone-stripping .toISOString().slice(0, 16) or toLocalDatetimeString in assessment flows', () => {
    const filesToCheck = [
      'pages/Assessments/AssessmentCreate.tsx',
      'pages/Assessments/AssessmentDetails.tsx',
      'components/assessments/AssessmentRevisionEditorModal.tsx',
      'components/assessments/AssessmentReopenModal.tsx',
    ];

    for (const relPath of filesToCheck) {
      const content = fs.readFileSync(path.join(adminSrcDir, relPath), 'utf8');
      expect(content).not.toMatch(/\.toISOString\(\)\.slice\(0,\s*16\)/);
      expect(content).not.toContain('toLocalDatetimeString');
    }
  });

  it('separates detail updates and schedule updates in AssessmentDetails.tsx', () => {
    const content = fs.readFileSync(
      path.join(adminSrcDir, 'pages/Assessments/AssessmentDetails.tsx'),
      'utf8'
    );

    expect(content).toContain("setEditStartTime(assessment.start_time || '')");
    expect(content).toContain("setEditEndTime(assessment.end_time || '')");
    expect(content).toContain('buildAssessmentDetailsDiff');
    expect(content).toContain('buildAssessmentScheduleDiff');
    expect(content).toContain('assessmentService.updateAssessmentDetails');
    expect(content).toContain('assessmentService.updateAssessmentSchedule');
    expect(content).toContain('if (!detailsDiff.changed && !scheduleDiff.changed)');
    expect(content).not.toContain('assessmentService.updateAssessment(');
  });

  it('keeps schedule read-only and preserves parent timestamps verbatim during revision republishing', () => {
    const content = fs.readFileSync(
      path.join(adminSrcDir, 'components/assessments/AssessmentRevisionEditorModal.tsx'),
      'utf8'
    );

    expect(content).toContain('start_time: assessment.start_time');
    expect(content).toContain('end_time: assessment.end_time');
    expect(content).toContain('Managed in Settings');
    expect(content).not.toContain('<DateTimePicker');
  });
});
