import { of } from 'rxjs';
import { PrintPdfService } from './print.service';
import { PrintPdfLandscapeService } from './print-pdf-landscape.service';
import { PrintPdfOnePageService } from './print-pdf-one-page.service';
import { PrintS89FromProgramService } from './print-s89-four-per-page.service';

describe('fechas de los PDF', () => {
  const schedule = { day: 3, midweekDayNext: 2, midweekChangeFrom: '2027-01-01' };
  const data = { getCongregation$: () => of(schedule), getPublisher: () => of({ congregation: { day: 3 } }) } as any;
  const week = (date: string, event: string | null = null) => ({
    meeting: { week: date, openingSong: '', weeklyBibleReading: '' },
    congregation: { day: 3 }, event,
    weeklyPrograms: [{ assignment: { sectionMeeting: 'SEAMOS MEJORES MAESTROS', number: 1 }, responsible: { fullName: 'Ana' } }],
  });

  it('aplica el horario de cada semana en los tres formatos y las hojas S-89', () => {
    const services = [new PrintPdfService(data), new PrintPdfLandscapeService(data), new PrintPdfOnePageService(data)];
    for (const service of services) {
      const header = (service as any).makeHeaderProgram.bind(service);
      expect(JSON.stringify(header(week('2026-12-28')))).toMatch(/30( DE DICIEMBRE|-12-2026)/);
      expect(JSON.stringify(header(week('2027-01-04')))).toMatch(/05( DE ENERO|-01-2027)/);
    }
    const forms = new PrintS89FromProgramService(data) as any;
    expect(forms.extractForms([week('2026-12-28'), week('2027-01-04')]).map((form: any) => form.date))
      .toEqual(['30-12-2026', '05-01-2027']);
    expect(forms.extractForms([week('2026-12-28', 'Visita del superintendente de circuito')])[0].date).toBe('29-12-2026');
  });
});
