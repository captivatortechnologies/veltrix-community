import { configurationCanvasService } from '../configuration-canvas.service';
import prisma from '../../../db';

// ---------------------------------------------------------------------------
// Mocks — the service talks only to prisma + two collaborators (logger and the
// central configuration-history service). We mock all three.
// ---------------------------------------------------------------------------

jest.mock('../../../db', () => {
  const model = () => ({
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    createMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    delete: jest.fn(),
    deleteMany: jest.fn(),
  });
  const db: any = {
    user: model(),
    tag: model(),
    configurationCanvas: model(),
    configurationCanvasComment: model(),
    configurationCanvasApproval: model(),
    configurationCanvasApprovalEnvironment: model(),
    configurationCanvasTag: model(),
    configurationCanvasHistory: model(),
    environmentPolicy: model(),
    configurationCanvasSection: model(),
    configurationCanvasField: model(),
  };
  // Callback-style transaction: run the callback against the same mock ("tx").
  db.$transaction = jest.fn((cb: any) => cb(db));
  return { __esModule: true, default: db };
});

jest.mock('../../../module/logger/logger.service', () => ({
  loggerService: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

jest.mock('../../../module/configuration-history/configuration-history.service', () => ({
  configurationHistoryService: {
    createHistoryEntry: jest.fn().mockResolvedValue({}),
    updateHistoryEntry: jest.fn().mockResolvedValue({}),
    findPendingApprovalForUser: jest.fn().mockResolvedValue(null),
  },
}));

const db = prisma as unknown as {
  user: Record<string, jest.Mock>;
  tag: Record<string, jest.Mock>;
  configurationCanvas: Record<string, jest.Mock>;
  configurationCanvasComment: Record<string, jest.Mock>;
  configurationCanvasApproval: Record<string, jest.Mock>;
  configurationCanvasApprovalEnvironment: Record<string, jest.Mock>;
  configurationCanvasTag: Record<string, jest.Mock>;
  configurationCanvasHistory: Record<string, jest.Mock>;
  environmentPolicy: Record<string, jest.Mock>;
  configurationCanvasSection: Record<string, jest.Mock>;
  configurationCanvasField: Record<string, jest.Mock>;
  $transaction: jest.Mock;
};

const CUSTOMER = 'cust-1';
const CANVAS = 'canvas-1';

beforeEach(() => {
  jest.clearAllMocks();
});

// ===========================================================================
// Review comments — CRUD + threading + ownership scoping
// ===========================================================================

describe('configurationCanvasService — review comments', () => {
  it('addComment creates a comment scoped to the owning canvas', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue({ id: CANVAS });
    db.configurationCanvasComment.create.mockResolvedValue({ id: 'c1', body: 'hi' });

    const result = await configurationCanvasService.addComment(CANVAS, CUSTOMER, 'user-1', {
      body: '  hi  ',
    });

    expect(db.configurationCanvas.findFirst).toHaveBeenCalledWith({
      where: { id: CANVAS, customerId: CUSTOMER },
      select: { id: true },
    });
    expect(db.configurationCanvasComment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          canvasId: CANVAS,
          userId: 'user-1',
          body: 'hi', // trimmed
          parentId: null,
          historyId: null,
        }),
      }),
    );
    expect(result).toEqual({ id: 'c1', body: 'hi' });
  });

  it('addComment rejects an empty body', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue({ id: CANVAS });
    await expect(
      configurationCanvasService.addComment(CANVAS, CUSTOMER, 'user-1', { body: '   ' }),
    ).rejects.toThrow('Comment body is required');
    expect(db.configurationCanvasComment.create).not.toHaveBeenCalled();
  });

  it('addComment inherits the parent version anchor for a reply', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue({ id: CANVAS });
    db.configurationCanvasComment.findFirst.mockResolvedValue({ id: 'c1', historyId: 'hist-9' });
    db.configurationCanvasHistory.findFirst.mockResolvedValue({ id: 'hist-9' });
    db.configurationCanvasComment.create.mockResolvedValue({ id: 'c2' });

    await configurationCanvasService.addComment(CANVAS, CUSTOMER, 'user-2', {
      body: 'reply',
      parentId: 'c1',
    });

    expect(db.configurationCanvasComment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ parentId: 'c1', historyId: 'hist-9' }),
      }),
    );
  });

  it('getComments returns a threaded tree (roots with nested replies)', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue({ id: CANVAS });
    db.configurationCanvasComment.findMany.mockResolvedValue([
      { id: 'c1', parentId: null, historyId: null, body: 'root' },
      { id: 'c2', parentId: 'c1', historyId: null, body: 'reply-1' },
      { id: 'c3', parentId: 'c2', historyId: null, body: 'reply-2' },
      { id: 'c4', parentId: null, historyId: null, body: 'root-2' },
    ]);

    const roots = await configurationCanvasService.getComments(CANVAS, CUSTOMER);

    expect(roots).toHaveLength(2);
    const first = roots.find((r) => r.id === 'c1')!;
    expect(first.replies).toHaveLength(1);
    expect(first.replies[0].id).toBe('c2');
    expect(first.replies[0].replies[0].id).toBe('c3'); // nested reply
  });

  it('getComments filters threads by version anchor when historyId is given', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue({ id: CANVAS });
    db.configurationCanvasComment.findMany.mockResolvedValue([
      { id: 'c1', parentId: null, historyId: 'hist-1', body: 'v1' },
      { id: 'c2', parentId: null, historyId: 'hist-2', body: 'v2' },
    ]);

    const roots = await configurationCanvasService.getComments(CANVAS, CUSTOMER, 'hist-2');
    expect(roots).toHaveLength(1);
    expect(roots[0].id).toBe('c2');
  });

  it('updateComment toggles resolved for the author', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue({ id: CANVAS });
    db.configurationCanvasComment.findFirst.mockResolvedValue({ id: 'c1', userId: 'author' });
    db.configurationCanvasComment.update.mockResolvedValue({ id: 'c1', resolved: true });

    await configurationCanvasService.updateComment(CANVAS, 'c1', CUSTOMER, 'author', {
      resolved: true,
    });

    expect(db.configurationCanvasComment.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'c1' }, data: { resolved: true } }),
    );
  });

  it('updateComment lets an assigned approver resolve someone else’s comment', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue({ id: CANVAS });
    db.configurationCanvasComment.findFirst.mockResolvedValue({ id: 'c1', userId: 'author' });
    db.configurationCanvasApproval.findFirst.mockResolvedValue({ id: 'ap-1' }); // reviewer
    db.configurationCanvasComment.update.mockResolvedValue({ id: 'c1', resolved: true });

    await configurationCanvasService.updateComment(CANVAS, 'c1', CUSTOMER, 'reviewer', {
      resolved: true,
    });

    expect(db.configurationCanvasComment.update).toHaveBeenCalled();
  });

  it('updateComment forbids a non-author, non-approver', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue({ id: CANVAS });
    db.configurationCanvasComment.findFirst.mockResolvedValue({ id: 'c1', userId: 'author' });
    db.configurationCanvasApproval.findFirst.mockResolvedValue(null); // not a reviewer

    await expect(
      configurationCanvasService.updateComment(CANVAS, 'c1', CUSTOMER, 'stranger', {
        resolved: true,
      }),
    ).rejects.toThrow('not allowed');
    expect(db.configurationCanvasComment.update).not.toHaveBeenCalled();
  });

  it('deleteComment removes the author’s own comment', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue({ id: CANVAS });
    db.configurationCanvasComment.findFirst.mockResolvedValue({ id: 'c1', userId: 'author' });
    db.configurationCanvasComment.delete.mockResolvedValue({ id: 'c1' });

    const ok = await configurationCanvasService.deleteComment(CANVAS, 'c1', CUSTOMER, 'author');
    expect(ok).toBe(true);
    expect(db.configurationCanvasComment.delete).toHaveBeenCalledWith({ where: { id: 'c1' } });
  });

  it('scopes every comment op by customer ownership (unknown canvas -> not found)', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue(null);

    await expect(
      configurationCanvasService.getComments(CANVAS, 'other-customer'),
    ).rejects.toThrow('Configuration canvas not found');
    await expect(
      configurationCanvasService.addComment(CANVAS, 'other-customer', 'u', { body: 'x' }),
    ).rejects.toThrow('Configuration canvas not found');
    await expect(
      configurationCanvasService.deleteComment(CANVAS, 'c1', 'other-customer', 'u'),
    ).rejects.toThrow('Configuration canvas not found');
    expect(db.configurationCanvasComment.findMany).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// Request changes — rejectCanvas -> CHANGES_REQUESTED, other rows survive
// ===========================================================================

describe('configurationCanvasService.rejectCanvas', () => {
  beforeEach(() => {
    // getApprovals() runs at the end and re-reads the canvas + approvals.
    db.configurationCanvas.findFirst.mockResolvedValue({
      id: CANVAS,
      customerId: CUSTOMER,
      status: 'PENDING_APPROVAL',
      version: 3,
      name: 'Prod indexes',
      toolType: 'edr',
    });
  });

  it('moves the canvas to CHANGES_REQUESTED without wiping other approvers’ rows', async () => {
    // The rejecting reviewer's own PENDING row.
    db.configurationCanvasApproval.findFirst.mockResolvedValue({ id: 'ap-2', status: 'PENDING' });
    // getApprovals() list after rejection — the other two rows still exist.
    db.configurationCanvasApproval.findMany.mockResolvedValue([
      { id: 'ap-1', status: 'APPROVED', approver: {}, environments: [] },
      { id: 'ap-2', status: 'REJECTED', approver: {}, environments: [] },
      { id: 'ap-3', status: 'PENDING', approver: {}, environments: [] },
    ]);

    const result = await configurationCanvasService.rejectCanvas(
      CANVAS,
      CUSTOMER,
      'reviewer-2',
      'Please fix retention',
    );

    // Only the rejecting reviewer's row was updated; NO deleteMany wiped the others.
    expect(db.configurationCanvasApproval.deleteMany).not.toHaveBeenCalled();
    expect(db.configurationCanvasApproval.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'ap-2' },
        data: expect.objectContaining({ status: 'REJECTED' }),
      }),
    );
    // Canvas moved to CHANGES_REQUESTED (not DRAFT).
    expect(db.configurationCanvas.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'CHANGES_REQUESTED' }),
      }),
    );
    // The surviving rows are reflected in the returned summary.
    expect(result.summary).toEqual({ total: 3, pending: 1, approved: 1, rejected: 1 });
  });

  it('requires a rejection reason', async () => {
    await expect(
      configurationCanvasService.rejectCanvas(CANVAS, CUSTOMER, 'reviewer-2', '   '),
    ).rejects.toThrow('Rejection reason is required');
  });
});

// ===========================================================================
// Policy-aware approval — minApprovers / requiredApproverRoles enforcement
// ===========================================================================

describe('configurationCanvasService.approveCanvas — policy enforcement', () => {
  const baseCanvas = {
    id: CANVAS,
    customerId: CUSTOMER,
    status: 'PENDING_APPROVAL',
    version: 1,
    name: 'Prod indexes',
    toolType: 'edr',
  };

  function primeApproval() {
    db.configurationCanvas.findFirst.mockResolvedValue(baseCanvas);
    db.configurationCanvasApproval.findFirst.mockResolvedValue({ id: 'ap-1', status: 'PENDING' });
    // resolveEnvironmentPolicy: canvas has a target environment tag.
    db.configurationCanvasApprovalEnvironment.findFirst.mockResolvedValue({ tagId: 'env-prod' });
  }

  it('does NOT finalize when approvedCount is below minApprovers', async () => {
    primeApproval();
    db.environmentPolicy.findFirst.mockResolvedValue({
      minApprovers: 2,
      requiredApproverRoles: [],
    });
    // Two assigned reviewers; only this one has approved.
    db.configurationCanvasApproval.findMany.mockResolvedValue([
      { id: 'ap-1', status: 'APPROVED', approver: { role: { name: 'sre' } }, environments: [] },
      { id: 'ap-2', status: 'PENDING', approver: { role: { name: 'sec' } }, environments: [] },
    ]);

    await configurationCanvasService.approveCanvas(CANVAS, CUSTOMER, 'reviewer-1');

    // Threshold (2) not met -> canvas is NOT promoted to APPROVED.
    expect(db.configurationCanvas.update).not.toHaveBeenCalled();
  });

  it('finalizes to APPROVED once minApprovers is satisfied', async () => {
    primeApproval();
    db.environmentPolicy.findFirst.mockResolvedValue({
      minApprovers: 1,
      requiredApproverRoles: [],
    });
    db.configurationCanvasApproval.findMany.mockResolvedValue([
      { id: 'ap-1', status: 'APPROVED', approver: { role: { name: 'sre' } }, environments: [] },
    ]);

    await configurationCanvasService.approveCanvas(CANVAS, CUSTOMER, 'reviewer-1');

    expect(db.configurationCanvas.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'APPROVED' }) }),
    );
  });

  it('blocks finalization until required approver roles are covered', async () => {
    primeApproval();
    db.environmentPolicy.findFirst.mockResolvedValue({
      minApprovers: 1,
      requiredApproverRoles: ['security-lead'],
    });
    // Approver's role does not cover the required 'security-lead'.
    db.configurationCanvasApproval.findMany.mockResolvedValue([
      { id: 'ap-1', status: 'APPROVED', approver: { role: { name: 'sre' } }, environments: [] },
    ]);

    await configurationCanvasService.approveCanvas(CANVAS, CUSTOMER, 'reviewer-1');
    expect(db.configurationCanvas.update).not.toHaveBeenCalled();
  });

  it('falls back to unanimous approval when no policy exists', async () => {
    primeApproval();
    db.configurationCanvasApprovalEnvironment.findFirst.mockResolvedValue(null);
    db.configurationCanvasTag.findFirst.mockResolvedValue(null); // no env -> null policy
    db.environmentPolicy.findFirst.mockResolvedValue(null);
    // All reviewers approved -> unanimous default finalizes.
    db.configurationCanvasApproval.findMany.mockResolvedValue([
      { id: 'ap-1', status: 'APPROVED', approver: { role: null }, environments: [] },
    ]);

    await configurationCanvasService.approveCanvas(CANVAS, CUSTOMER, 'reviewer-1');
    expect(db.configurationCanvas.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'APPROVED' }) }),
    );
  });
});

// ===========================================================================
// Re-approval on edit — a content edit to an already-approved (or deployed /
// failed) canvas must invalidate the prior sign-off: reset to DRAFT + clear
// approvals, so the approval bar is re-met before it can deploy again.
// ===========================================================================

describe('configurationCanvasService.update — re-approval on edit', () => {
  const CONTENT_EDIT = { sections: [{ name: 'Section', order: 0, fields: [] }] } as never;

  beforeEach(() => {
    db.configurationCanvasHistory.create.mockResolvedValue({ id: 'hist-1' });
  });

  it('resets an APPROVED canvas to DRAFT and clears approvals when its content is edited', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue({
      id: CANVAS, version: 3, status: 'APPROVED', name: 'n', description: 'd', sections: [], tags: [],
    });

    await configurationCanvasService.update(CANVAS, CONTENT_EDIT, CUSTOMER, 'user-1');

    expect(db.configurationCanvas.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: CANVAS }, data: expect.objectContaining({ status: 'DRAFT' }) }),
    );
    expect(db.configurationCanvasApproval.deleteMany).toHaveBeenCalledWith({ where: { canvasId: CANVAS } });
  });

  it('does NOT change status or wipe approvals when a DRAFT canvas is edited', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue({
      id: CANVAS, version: 1, status: 'DRAFT', name: 'n', description: 'd', sections: [], tags: [],
    });

    await configurationCanvasService.update(CANVAS, CONTENT_EDIT, CUSTOMER, 'user-1');

    // DRAFT is already editable — status stays undefined (unchanged) and no wipe.
    const updateArg = db.configurationCanvas.update.mock.calls[0][0];
    expect(updateArg.data.status).toBeUndefined();
    expect(db.configurationCanvasApproval.deleteMany).not.toHaveBeenCalled();
  });

  it('preserves the section id across the delete+recreate so a rename hits the same target', async () => {
    // A stable item id is what lets deploy handlers key rename-safe external-id
    // maps on the section — regenerating it on every edit created duplicates.
    const STABLE_ID = 'item-stable-123';
    db.configurationCanvas.findFirst.mockResolvedValue({
      id: CANVAS, version: 1, status: 'DRAFT', name: 'n', description: 'd', sections: [], tags: [],
    });
    db.configurationCanvasSection.create.mockResolvedValue({ id: STABLE_ID });

    const RENAME_EDIT = {
      sections: [{ id: STABLE_ID, name: 'Renamed Group', order: 0, fields: [] }],
    } as never;

    await configurationCanvasService.update(CANVAS, RENAME_EDIT, CUSTOMER, 'user-1');

    expect(db.configurationCanvasSection.deleteMany).toHaveBeenCalledWith({ where: { canvasId: CANVAS } });
    expect(db.configurationCanvasSection.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ id: STABLE_ID, name: 'Renamed Group' }),
      }),
    );
  });

  it('does NOT reset a DEPLOYED canvas to DRAFT on a no-op save (content unchanged)', async () => {
    // Edit → Save with nothing changed must keep the config deployed + approved.
    db.configurationCanvas.findFirst.mockResolvedValue({
      id: CANVAS,
      version: 5,
      status: 'DEPLOYED',
      name: 'n',
      description: 'd',
      sections: [{ name: 'Section', order: 0, fields: [] }],
      tags: [],
    });
    db.configurationCanvasSection.create.mockResolvedValue({ id: 's1' });

    // Same content re-sent unchanged (order differences are not content changes).
    const NOOP = { sections: [{ name: 'Section', order: 0, fields: [] }] } as never;
    await configurationCanvasService.update(CANVAS, NOOP, CUSTOMER, 'user-1');

    const updateArg = db.configurationCanvas.update.mock.calls[0][0];
    expect(updateArg.data.status).toBeUndefined(); // stays DEPLOYED, not reset to DRAFT
    expect(db.configurationCanvasApproval.deleteMany).not.toHaveBeenCalled();
  });

  it('DOES reset a DEPLOYED canvas to DRAFT when a field value actually changes', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue({
      id: CANVAS,
      version: 5,
      status: 'DEPLOYED',
      name: 'n',
      description: 'd',
      sections: [{ name: 'S', order: 0, fields: [{ key: 'index', value: 'main' }] }],
      tags: [],
    });
    db.configurationCanvasSection.create.mockResolvedValue({ id: 's1' });

    const REAL_EDIT = {
      sections: [{ name: 'S', order: 0, fields: [{ key: 'index', value: 'security' }] }],
    } as never;
    await configurationCanvasService.update(CANVAS, REAL_EDIT, CUSTOMER, 'user-1');

    expect(db.configurationCanvas.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'DRAFT' }) }),
    );
    expect(db.configurationCanvasApproval.deleteMany).toHaveBeenCalledWith({ where: { canvasId: CANVAS } });
  });
});

describe('approval targets', () => {
  beforeEach(() => {
    db.configurationCanvas.findFirst.mockResolvedValue({ id: CANVAS, status: 'DRAFT', sections: [] });
  });
  const submit = () => configurationCanvasService.submitForApproval(CANVAS, ['user-1'], ['tag-1'], CUSTOMER, 'author');

  it('requires an active reviewer in the canvas tenant', async () => {
    db.user.findMany.mockResolvedValueOnce([]);
    await expect(submit()).rejects.toThrow(/active approvers/);
    expect(db.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: ['user-1'] }, customerId: CUSTOMER, isActive: true },
    }));
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a non-interactive API identity', async () => {
    db.user.findMany.mockResolvedValueOnce([{ id: 'user-1', email: 'service@demo.apikey.system.veltrix.internal' }]);
    await expect(submit()).rejects.toThrow(/API identities/);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('requires a target in the canvas tenant', async () => {
    db.user.findMany.mockResolvedValueOnce([{ id: 'user-1', email: 'sandbox@example.test' }]);
    db.tag.findMany.mockResolvedValueOnce([]);
    await expect(submit()).rejects.toThrow(/target environments/);
    expect(db.tag.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: ['tag-1'] }, customerId: CUSTOMER },
    }));
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe('Independent approval requests', () => {
  it.each(['creator', 'sender'])('rejects %s before saving any approvals', async reviewer => {
    db.configurationCanvas.findFirst.mockResolvedValueOnce({ id: CANVAS, createdById: 'creator', status: 'DRAFT', sections: [] })
    await expect(configurationCanvasService.submitForApproval(CANVAS, [reviewer], [], CUSTOMER, 'sender', undefined, true))
      .rejects.toThrow(/Independent review/)
  })
})

describe('saved review targets', () => {
  const tags = [{ tagId: 'test' }, { tagId: 'stage' }];
  it('defaults missing approval targets to all saved environments within the tenant', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue({
      id: CANVAS, customerId: CUSTOMER, version: 1, status: 'DRAFT', sections: [], tags,
    });
    db.user.findMany.mockResolvedValue([{ id: 'user-1', email: 'reviewer@example.test' }]);
    db.tag.findMany.mockResolvedValue(tags.map(t => ({ id: t.tagId })));
    db.configurationCanvasApproval.findMany.mockResolvedValue([]);
    db.configurationCanvasApproval.create.mockResolvedValue({ id: 'ap-1' });
    await configurationCanvasService.submitForApproval(CANVAS, ['user-1'], [], CUSTOMER, 'author');
    expect(db.configurationCanvasApprovalEnvironment.createMany).toHaveBeenCalledWith({
      data: tags.map(t => ({ approvalId: 'ap-1', tagId: t.tagId })),
    });
  });

  it('requires the second environment threshold even if the first policy passes', async () => {
    db.configurationCanvas.findFirst.mockResolvedValue({
      id: CANVAS, customerId: CUSTOMER, version: 1, status: 'PENDING_APPROVAL', toolType: 'edr', tags,
    });
    db.configurationCanvasApproval.findFirst.mockResolvedValue({ id: 'ap-1', status: 'PENDING' });
    db.configurationCanvasApproval.findMany.mockResolvedValue([
      { id: 'ap-1', status: 'PENDING', approver: {}, environments: tags },
      { id: 'ap-2', status: 'PENDING', approver: {}, environments: tags },
    ]);
    db.environmentPolicy.findFirst.mockImplementation(({ where }) => ({ minApprovers: where.tagId === 'stage' ? 2 : 1 }));
    await configurationCanvasService.approveCanvas(CANVAS, CUSTOMER, 'user-1');
    expect(db.configurationCanvas.update).not.toHaveBeenCalled();
  });
});

it('copies saved environments to a fresh draft without copying approvals', async () => {
  db.configurationCanvas.findFirst.mockResolvedValue({
    name: 'Original', toolType: 'auth0', entityType: 'roles', sections: [],
    tags: [{ tagId: 'test' }, { tagId: 'stage' }], status: 'APPROVED',
  });
  const create = jest.spyOn(configurationCanvasService, 'create').mockResolvedValue({} as never);
  try {
    await configurationCanvasService.duplicate(CANVAS, 'Copy', CUSTOMER, 'author');
    const input = create.mock.calls[0][0];
    expect(input.tagIds).toEqual(['test', 'stage']);
    expect(input).not.toHaveProperty('status');
    expect(input).not.toHaveProperty('approvals');
  } finally {
    create.mockRestore();
  }
});
