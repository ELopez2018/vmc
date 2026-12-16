import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CongregationsListComponent } from './congregations-list.component';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MatSlideToggle, MatSlideToggleChange } from '@angular/material/slide-toggle';
import { DataService } from 'src/app/core/services/data/data.service';

describe('CongregationsListComponent', () => {
  let component: CongregationsListComponent;
  let fixture: ComponentFixture<CongregationsListComponent>;
  let http: HttpTestingController;
  const congregation = { id: 5, name: 'Ejemplo', number: '00005', day: 3, hour: '18:30:00', acctive: true,
    midweekDayNext: 2, midweekTimeNext: '18:30', midweekChangeFrom: '2027-01-01',
    weekendDay: 7, weekendTime: '10:30', weekendDayNext: 6, weekendTimeNext: '16:00', weekendChangeFrom: '2027-01-01', fontColorPublisher: '#123456' };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CongregationsListComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations()],
    })
    .compileComponents();

    fixture = TestBed.createComponent(CongregationsListComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(req => req.url.endsWith('/congregations')).flush([congregation]);
  });

  afterEach(() => http.verify());

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('sends the literal acctive field and preserves the old state until saved', () => {
    const source = { checked: false } as MatSlideToggle;
    component.toggleActivity(congregation, { checked: false, source } as MatSlideToggleChange);
    expect(component.savingIds.has(5)).toBeTrue();
    expect(source.checked).toBeTrue();
    expect(component.dataSource.data[0].acctive).toBeTrue();
    const request = http.expectOne(req => req.url.endsWith('/congregations/5'));
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ ...congregation, acctive: false });
    request.flush({ ...congregation, acctive: false });
    expect(component.dataSource.data[0].acctive).toBeFalse();
    expect(component.savingIds.has(5)).toBeFalse();
  });

  it('keeps the current activity state on failure and allows retry', () => {
    const source = { checked: false } as MatSlideToggle;
    component.toggleActivity(congregation, { checked: false, source } as MatSlideToggleChange);
    http.expectOne(req => req.url.endsWith('/congregations/5')).flush({ message: 'Error' }, { status: 500, statusText: 'Error' });
    expect(component.dataSource.data[0].acctive).toBeTrue();
    expect(source.checked).toBeTrue();
    expect(component.savingIds.has(5)).toBeFalse();
  });

  it('consulta el detalle y conserva los horarios al editar', () => {
    component.onEdit(congregation);
    const load = http.expectOne(req => req.url.endsWith('/congregations/by-id'));
    expect(load.request.params.get('assignment')).toBe('consulta');
    load.flush(congregation);
    component.editForm.patchValue({ name: 'Actualizada' });
    component.saveEdit();
    const save = http.expectOne(req => req.url.endsWith('/congregations/5'));
    expect(save.request.body.midweekDayNext).toBe(2);
    expect(save.request.body.midweekTimeNext).toBe('18:30');
    expect(save.request.body.midweekChangeFrom).toBe('2027-01-01');
    expect(save.request.body.weekendDayNext).toBe(6);
    expect(save.request.body.weekendChangeFrom).toBe('2027-01-01');
    expect(save.request.body.assistantAdviserId).toBeUndefined();
    save.flush({ ...congregation, name: 'Actualizada' });
  });

  it('permite programar domingo y cancelar el cambio entre semana', () => {
    component.onEdit(congregation);
    http.expectOne(req => req.url.endsWith('/congregations/by-id')).flush(congregation);
    component.editForm.patchValue({ midweekDayNext: 0, midweekTimeNext: '', midweekChangeFrom: '2027-01-01' });
    component.saveEdit();
    const save = http.expectOne(req => req.url.endsWith('/congregations/5'));
    expect(save.request.body.midweekDayNext).toBe(0);
    expect(save.request.body.midweekTimeNext).toBeNull();
    save.flush(congregation);
    component.onEdit(congregation);
    http.expectOne(req => req.url.endsWith('/congregations/by-id')).flush(congregation);
    component.editForm.patchValue({ midweekDayNext: null, midweekTimeNext: '', midweekChangeFrom: '' });
    component.saveEdit();
    const cancel = http.expectOne(req => req.url.endsWith('/congregations/5'));
    expect([cancel.request.body.midweekDayNext, cancel.request.body.midweekTimeNext, cancel.request.body.midweekChangeFrom]).toEqual([null, null, null]);
    cancel.flush(congregation);
  });

  it('recarga los programas después de confirmar el recálculo', () => {
    spyOn(window, 'confirm').and.returnValue(true);
    const data = TestBed.inject(DataService);
    const refresh = spyOn(data, 'refreshPrograms');
    component.recalculateDate.setValue('2027-01-01');
    component.recalculate(congregation);
    const request = http.expectOne(req => req.url.endsWith('/congregations/update'));
    expect(request.request.params.get('fecha')).toBe('2027-01-01');
    request.flush('Actualización realizada correctamente');
    expect(refresh).toHaveBeenCalledWith(5);
  });

  it('crea la sala auxiliar y vuelve a consultar salas y programas', () => {
    component.runProgramOperation(congregation, true);
    expect(component.operationIds.has(5)).toBeTrue();
    const request = http.expectOne(req => req.url.endsWith('/rooms/auxiliary'));
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ congregationId: 5 });
    request.flush({ message: 'Sala B completada' });
    http.expectOne(req => req.url.endsWith('/meetings/program-all-weeks/5')).flush([]);
    http.expectOne(req => req.url.endsWith('/rooms/5')).flush([{ id: 1, room: 'A' }, { id: 2, room: 'B' }]);
    expect(component.refreshedCounts[5]).toEqual({ programs: 0, rooms: 2 });
    expect(component.operationIds.has(5)).toBeFalse();
  });

  it('permite reintentar si falla la creación de la sala B', () => {
    component.runProgramOperation(congregation, true);
    http.expectOne(req => req.url.endsWith('/rooms/auxiliary')).flush({ message: 'Hora inválida' }, { status: 400, statusText: 'Bad Request' });
    expect(component.operationIds.has(5)).toBeFalse();
    expect(component.refreshedCounts[5]).toBeUndefined();
  });
});
