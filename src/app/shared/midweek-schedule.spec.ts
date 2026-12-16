import { Utils } from './Utils';
import { Congregation } from '../core/interfaces/reuniones.interface';

describe('midweek schedule', () => {
  it('uses the new day only when that meeting falls on or after its effective date', () => {
    const congregation = { midweekDayNext: 2, midweekTimeNext: '18:30', midweekChangeFrom: '2027-01-01' } as Congregation;
    expect(Utils.midweekDayForWeek('2026-12-28', congregation, 3)).toBe(3);
    expect(Utils.midweekDayForWeek('2027-01-04', congregation, 3)).toBe(2);
    expect(Utils.showDayOfMeeting('2026-12-28', Utils.midweekDayForWeek('2026-12-28', congregation, 3))).toBe('30-12-2026');
    expect(Utils.showDayOfMeeting('2027-01-04', Utils.midweekDayForWeek('2027-01-04', congregation, 3))).toBe('05-01-2027');
    expect(Utils.showDayOfMeeting('2027-01-04', 0)).toBe('10-01-2027');
  });
});
