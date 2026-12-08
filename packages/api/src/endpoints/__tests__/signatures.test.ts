import { createTestContext, lastRequest } from '../../__tests__/helpers';
import * as api from '../../index';

const body = (config: { data?: unknown }) => JSON.parse(String(config.data));

describe('e-Sign in the apps (Signatures v4)', () => {
  it('reads a signature point, the subject signatures and the signing artifact by kind and subject id', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getSignaturePoint(ctx, { kind: 30, subjectId: 'task-1' });
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Signatures/GetSignaturePoint?kind=30&subjectId=task-1' });
    await api.getSubjectSignatures(ctx, { kind: 6, subjectId: 'tr-9' });
    expect(lastRequest(adapter).url).toBe('/Signatures/GetSubjectSignatures?kind=6&subjectId=tr-9');
    await api.getSigningArtifact(ctx, { kind: 6, subjectId: 'tr-9' });
    expect(lastRequest(adapter).url).toBe('/Signatures/GetSigningArtifact?kind=6&subjectId=tr-9');
  });

  it('reads the pending steps and one request by id', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getMyPendingSignatures(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Signatures/GetMyPendingSignatures' });
    await api.getSignatureStep(ctx, { requestId: 41 });
    expect(lastRequest(adapter).url).toBe('/Signatures/GetSignatureStep?requestId=41');
  });

  it('posts a point signature with the content hash the member saw, and each step decision as JSON', async () => {
    const { ctx, adapter } = createTestContext();

    await api.signPoint(ctx, { Kind: 30, SubjectId: 'task-1', ArtifactSha256: 'abc' });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Signatures/SignPoint' });
    expect(body(lastRequest(adapter))).toEqual({ Kind: 30, SubjectId: 'task-1', ArtifactSha256: 'abc' });

    await api.signStep(ctx, { SignatureRequestId: 41, SignatureRequestSignerId: 7 });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Signatures/SignStep' });
    expect(body(lastRequest(adapter))).toEqual({ SignatureRequestId: 41, SignatureRequestSignerId: 7 });

    await api.declineStep(ctx, { SignatureRequestId: 41, SignatureRequestSignerId: 7, Reason: 'Wrong amount' });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Signatures/DeclineStep' });
    expect(body(lastRequest(adapter))).toEqual({ SignatureRequestId: 41, SignatureRequestSignerId: 7, Reason: 'Wrong amount' });
  });

  it('posts an offline in-person capture bound to the revision the device showed', async () => {
    const { ctx, adapter } = createTestContext();
    const capture = { Kind: 6, SubjectId: 'tr-9', BoundRevisionSha256: 'rev', PrintedName: 'Pat Doe', SignatureImage: 'data:image/png;base64,AAAA', CapturedOnUtc: '2026-12-07T10:00:00Z' };

    await api.captureOfflineSignature(ctx, capture);
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Signatures/CaptureOffline' });
    expect(body(lastRequest(adapter))).toEqual(capture);
  });

  it('posts a signed-on-paper attestation with the signer name and the revision the member saw', async () => {
    const { ctx, adapter } = createTestContext();
    const paper = { Kind: 6, SubjectId: 'tr-9', SignerName: 'Pat Doe', BoundRevisionSha256: 'rev' };

    await api.recordPaperSignature(ctx, paper);
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Signatures/RecordPaperSignature' });
    expect(body(lastRequest(adapter))).toEqual(paper);
  });
});
