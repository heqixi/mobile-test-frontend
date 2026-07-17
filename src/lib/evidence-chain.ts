/**
 * Instruction Visual Evidence 链式验证（前端）：
 * - 非末步：本步成功 → candidate；下游成功 → Golden
 * - 末步：Judge 成功 → 直接 Golden
 * - Judge 失败 Replay：上一步 Golden=PreCondition；本步 Golden=Expectation
 */

import type {
  ExpectationEvidenceBindingDto,
  InstructionDto,
  PreconditionEvidenceBindingDto,
  StoredVisualEvidenceDto,
} from '../types/console';

function readBinding(
  instruction: InstructionDto,
): ExpectationEvidenceBindingDto | undefined {
  const raw = instruction.metadata?.expectationEvidence;
  if (!raw || typeof raw !== 'object') return undefined;
  return raw as ExpectationEvidenceBindingDto;
}

function withBinding(
  instruction: InstructionDto,
  binding: ExpectationEvidenceBindingDto,
): InstructionDto {
  return {
    ...instruction,
    metadata: {
      ...(instruction.metadata ?? {}),
      expectationEvidence: binding,
    },
  };
}

function expectationSnapshotOf(inst: InstructionDto): string {
  return typeof inst.expectation === 'string'
    ? inst.expectation
    : JSON.stringify(inst.expectation);
}

function readGolden(
  instruction: InstructionDto,
): StoredVisualEvidenceDto | undefined {
  const b = readBinding(instruction);
  const g = b?.golden;
  if (!g) return undefined;
  if (g.review.status === 'rejected') return undefined;
  if (g.validation?.status === 'false_positive') return undefined;
  if (
    !(
      g.assets.imageHttpUrl ||
      g.assets.localPath ||
      g.assets.screenshotDataUrl ||
      g.assets.annotatedDataUrl
    )
  ) {
    return undefined;
  }
  return g;
}

export function findInstructionIndex(
  instructions: InstructionDto[],
  instructionId: string,
): number {
  return instructions.findIndex((i) => i.instructionId === instructionId);
}

export function findNextInstruction(
  instructions: InstructionDto[],
  instructionId: string,
): InstructionDto | undefined {
  const idx = findInstructionIndex(instructions, instructionId);
  if (idx < 0 || idx >= instructions.length - 1) return undefined;
  return instructions[idx + 1];
}

export function findPreviousInstruction(
  instructions: InstructionDto[],
  instructionId: string,
): InstructionDto | undefined {
  const idx = findInstructionIndex(instructions, instructionId);
  if (idx <= 0) return undefined;
  return instructions[idx - 1];
}

/**
 * 运行前注入：
 * - isLastInstruction（末步直接 Golden）
 * - preconditionEvidence（上一步 Golden）
 * - 使用列表中最新的本步 expectationEvidence
 */
export function enrichInstructionForRun(
  instruction: InstructionDto,
  allInstructions: InstructionDto[],
): InstructionDto {
  const idx = findInstructionIndex(
    allInstructions,
    instruction.instructionId,
  );
  const fresh = idx >= 0 ? allInstructions[idx]! : instruction;
  const isLast =
    allInstructions.length > 0 &&
    idx === allInstructions.length - 1;
  const previous = idx > 0 ? allInstructions[idx - 1] : undefined;
  const prevGolden = previous ? readGolden(previous) : undefined;

  const preconditionEvidence: PreconditionEvidenceBindingDto | undefined =
    previous && prevGolden
      ? {
          sourceInstructionId: previous.instructionId,
          sourceExpectationSnapshot: expectationSnapshotOf(previous),
          golden: prevGolden,
        }
      : undefined;

  const meta: Record<string, unknown> = {
    ...(fresh.metadata ?? {}),
    isLastInstruction: isLast,
  };
  if (preconditionEvidence) {
    meta.preconditionEvidence = preconditionEvidence;
  } else {
    delete meta.preconditionEvidence;
  }

  return {
    ...fresh,
    metadata: meta,
  };
}

/** 下游成功 → 上一步 candidate → golden (true_positive) */
export function promotePreviousEvidenceOnSuccessorSuccess(
  instructions: InstructionDto[],
  previousInstructionId: string,
  successorInstructionId: string,
): InstructionDto[] {
  return instructions.map((inst) => {
    if (inst.instructionId !== previousInstructionId) return inst;
    const binding = readBinding(inst);
    if (!binding?.candidate) return inst;
    if (binding.candidate.validation?.status === 'false_positive') return inst;
    const now = new Date().toISOString();
    const history = [
      ...(binding.history ?? []),
      ...(binding.golden ? [binding.golden] : []),
    ];
    const golden: StoredVisualEvidenceDto = {
      ...binding.candidate,
      review: {
        status: 'approved',
        reviewedAt: now,
        reviewer: 'successor-instruction',
        note: `validated by successor ${successorInstructionId}`,
      },
      validation: {
        status: 'true_positive',
        successorInstructionId,
        validatedAt: now,
        note: '下游 Instruction 成功，确认本步 VisualEvidence 为 true-positive',
      },
    };
    return withBinding(inst, {
      ...binding,
      golden,
      candidate: undefined,
      history,
    });
  });
}

/** 末步成功 → candidate/pending 直接升 Golden */
export function promoteEvidenceAsCaseTail(
  instructions: InstructionDto[],
  instructionId: string,
): InstructionDto[] {
  return instructions.map((inst) => {
    if (inst.instructionId !== instructionId) return inst;
    const binding = readBinding(inst);
    const source = binding?.candidate ?? binding?.golden;
    if (!source) return inst;
    if (source.validation?.status === 'true_positive' && binding?.golden) {
      return inst;
    }
    const now = new Date().toISOString();
    const history = [
      ...(binding?.history ?? []),
      ...(binding?.golden && binding.candidate ? [binding.golden] : []),
    ];
    const golden: StoredVisualEvidenceDto = {
      ...source,
      review: {
        status: 'approved',
        reviewedAt: now,
        reviewer: 'case-tail',
        note: 'last instruction — no successor required',
      },
      validation: {
        status: 'true_positive',
        validatedAt: now,
        note: '末步无需下游验证；Judge 成功即 Golden',
      },
    };
    return withBinding(inst, {
      expectationSnapshot:
        binding?.expectationSnapshot ?? expectationSnapshotOf(inst),
      golden,
      candidate: undefined,
      history,
    });
  });
}

/** 下游失败 → 上一步 candidate 标 false_positive */
export function markPreviousEvidenceFalsePositive(
  instructions: InstructionDto[],
  previousInstructionId: string,
  successorInstructionId: string,
  reason?: string,
): InstructionDto[] {
  return instructions.map((inst) => {
    if (inst.instructionId !== previousInstructionId) return inst;
    const binding = readBinding(inst);
    if (!binding?.candidate) return inst;
    const now = new Date().toISOString();
    return withBinding(inst, {
      ...binding,
      candidate: {
        ...binding.candidate,
        review: {
          ...binding.candidate.review,
          status: 'rejected',
          reviewedAt: now,
          reviewer: 'successor-instruction',
          note: reason?.slice(0, 200) ?? 'successor instruction failed',
        },
        validation: {
          status: 'false_positive',
          successorInstructionId,
          validatedAt: now,
          note: '下游 Instruction 失败；本步可能为 false-positive，不作 Golden',
        },
      },
    });
  });
}

/** 从 SSE 事件构造 candidate / golden 写入列表 */
export function applyVisualEvidenceSseBind(
  instructions: InstructionDto[],
  input: {
    instructionId: string;
    evidenceId: string;
    at: string;
    as: 'candidate' | 'golden';
    annotatedDataUrl?: string;
    screenshotDataUrl?: string;
    imageHttpUrl?: string;
    localPath?: string;
    fileUrl?: string;
    regions?: Array<{
      id: string;
      label: string;
      phrase: string;
      locateOk: boolean;
    }>;
  },
): InstructionDto[] {
  return instructions.map((inst) => {
    if (inst.instructionId !== input.instructionId) return inst;
    const expectation = expectationSnapshotOf(inst);
    const stored: StoredVisualEvidenceDto = {
      evidenceId: input.evidenceId,
      createdAt: input.at,
      review:
        input.as === 'golden'
          ? {
              status: 'approved',
              reviewedAt: input.at,
              reviewer: 'case-tail',
              note: 'last instruction — no successor required',
            }
          : {
              status: 'pending',
              note: 'awaiting successor instruction success',
            },
      validation:
        input.as === 'golden'
          ? {
              status: 'true_positive',
              validatedAt: input.at,
              note: '末步无需下游验证；Judge 成功即 Golden',
            }
          : {
              status: 'awaiting_successor',
              note: '本步成功态是下一步初始条件；待下游 Instruction 成功后升为 Golden',
            },
      assets: {
        annotatedDataUrl: input.annotatedDataUrl,
        screenshotDataUrl: input.screenshotDataUrl,
        imageHttpUrl: input.imageHttpUrl,
        localPath: input.localPath,
        fileUrl: input.fileUrl,
      },
      regions: (input.regions ?? []).map((r) => ({
        id: r.id,
        label: r.label,
        phrase: r.phrase,
        role: 'expectation',
        locateOk: r.locateOk,
      })),
    };
    const prev = readBinding(inst) ?? { expectationSnapshot: expectation };
    if (input.as === 'golden') {
      const history = [
        ...(prev.history ?? []),
        ...(prev.golden ? [prev.golden] : []),
      ];
      return withBinding(inst, {
        ...prev,
        expectationSnapshot: expectation,
        golden: stored,
        candidate: undefined,
        history,
      });
    }
    return withBinding(inst, {
      ...prev,
      expectationSnapshot: expectation,
      candidate: stored,
    });
  });
}
