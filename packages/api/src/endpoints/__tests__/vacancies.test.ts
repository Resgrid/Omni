import { createTestContext, lastRequest } from '../../__tests__/helpers';
import * as api from '../../index';

const body = (config: { data?: unknown }) => JSON.parse(String(config.data));

describe('Shifts vacancies and callbacks (Vacancies v4)', () => {
  it('reads the board with its filters, one vacancy and my offers by query', async () => {
    const { ctx, adapter } = createTestContext();

    await api.getVacancies(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Vacancies/GetVacancies' });
    await api.getVacancies(ctx, { status: 1, groupId: 4 });
    expect(lastRequest(adapter).url).toBe('/Vacancies/GetVacancies?status=1&groupId=4');
    await api.getVacancy(ctx, { staffingVacancyId: 31 });
    expect(lastRequest(adapter).url).toBe('/Vacancies/GetVacancy?staffingVacancyId=31');
    await api.getMyOffers(ctx);
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Vacancies/GetMyOffers' });
  });

  it('posts each write as JSON, and an offer answer by id or by token', async () => {
    const { ctx, adapter } = createTestContext();

    await api.openVacancy(ctx, { ShiftDayId: 812, ShiftPositionId: 3, Cause: 0 });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Vacancies/OpenVacancy' });
    expect(body(lastRequest(adapter))).toEqual({ ShiftDayId: 812, ShiftPositionId: 3, Cause: 0 });
    await api.previewCampaign(ctx, { StaffingVacancyId: 31 });
    expect(lastRequest(adapter).url).toBe('/Vacancies/PreviewCampaign');
    await api.startCampaign(ctx, { StaffingVacancyId: 31 });
    expect(lastRequest(adapter).url).toBe('/Vacancies/StartCampaign');
    expect(body(lastRequest(adapter))).toEqual({ StaffingVacancyId: 31 });
    await api.stopCampaign(ctx, { StaffingVacancyId: 31, ReasonCode: 2 });
    expect(lastRequest(adapter).url).toBe('/Vacancies/StopCampaign');
    await api.cancelVacancy(ctx, { StaffingVacancyId: 31, ReasonCode: 1 });
    expect(lastRequest(adapter).url).toBe('/Vacancies/CancelVacancy');
    expect(body(lastRequest(adapter))).toEqual({ StaffingVacancyId: 31, ReasonCode: 1 });
    await api.fillVacancy(ctx, { StaffingVacancyId: 31, UserId: 'u-1', ReasonCode: 6 });
    expect(lastRequest(adapter).url).toBe('/Vacancies/FillVacancy');

    await api.respondToOffer(ctx, { VacancyOfferId: 9, Accept: true });
    expect(lastRequest(adapter)).toMatchObject({ method: 'post', url: '/Vacancies/RespondToOffer' });
    expect(body(lastRequest(adapter))).toEqual({ VacancyOfferId: 9, Accept: true });
    await api.respondToOffer(ctx, { Token: 'abc123', Accept: false });
    expect(body(lastRequest(adapter))).toEqual({ Token: 'abc123', Accept: false });
  });

  it("reads one Workforce Pro batch's seats by its key (encoded)", async () => {
    const { ctx, adapter } = createTestContext();

    await api.getBatchOffers(ctx, { batchKey: 'b-7f' });
    expect(lastRequest(adapter)).toMatchObject({ method: 'get', url: '/Vacancies/GetBatchOffers?batchKey=b-7f' });
    await api.getBatchOffers(ctx, { batchKey: 'a b&c' });
    expect(lastRequest(adapter).url).toBe('/Vacancies/GetBatchOffers?batchKey=a+b%26c');
  });
});
