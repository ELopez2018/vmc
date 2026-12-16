import { Component, OnInit } from '@angular/core';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { MatButtonModule } from '@angular/material/button';
import { CongregationsService } from 'src/app/core/services/congregations/congregations.service';
import { Congregation, Room } from 'src/app/core/interfaces/reuniones.interface';
import { MatIconModule } from "@angular/material/icon";
import { MatSlideToggleChange, MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { catchError, finalize, forkJoin, of, take } from 'rxjs';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MeetingsService } from 'src/app/core/services/meetings/meetings.service';
import { RoomsService } from 'src/app/core/services/rooms/rooms.service';
import { DataService } from 'src/app/core/services/data/data.service';

@Component({
  selector: 'vmc-congregations-list',
  templateUrl: './congregations-list.component.html',
  styleUrls: ['./congregations-list.component.scss'],
  standalone : true,
  imports: [MatTableModule, MatIconModule, MatButtonModule, MatSlideToggleModule, MatSnackBarModule, ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatTooltipModule]
})
export class CongregationsListComponent implements OnInit {
  showCreate = false;
  creating = false;
  readonly days = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.pattern(/.*\S.*/)]],
    number: ['', [Validators.required, Validators.pattern(/.*\S.*/)]],
    day: [3, [Validators.required]],
    hour: ['', [Validators.required, Validators.pattern(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/)]],
    acctive: [true],
    weekendDay: [null as number | null],
    weekendTime: [''],
    fontColorPublisher: [''],
  });
  editing: Congregation | null = null;
  editingRooms: Congregation | null = null;
  roomList: Room[] = [];
  roomId: number | null = null;
  roomSaving = false;
  roomForm = this.fb.group({ code: ['', [Validators.required, Validators.pattern(/^\s*[^\s]\s*$/)]] });
  editForm = this.fb.group({
    name: ['', [Validators.required, Validators.pattern(/.*\S.*/)]], number: [''], day: [null as number | null],
    hour: ['', Validators.pattern(/^$|^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/)],
    midweekDayNext: [null as number | null], midweekTimeNext: ['', Validators.pattern(/^$|^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/)], midweekChangeFrom: [''],
    weekendDay: [null as number | null], weekendTime: ['', Validators.pattern(/^$|^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/)],
    weekendDayNext: [null as number | null], weekendTimeNext: ['', Validators.pattern(/^$|^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/)],
    weekendChangeFrom: [''], fontColorPublisher: [''], acctive: [true],
  });
  recalculateDate = this.fb.nonNullable.control('', Validators.required);
  readonly operationIds = new Set<number>();
  readonly refreshedCounts: Record<number, { programs: number; rooms: number }> = {};
  displayedColumns: string[] = ['name', 'number', 'day', 'hour', 'acctive', 'fontColorPublisher', 'actions'];
  dataSource = new MatTableDataSource<Congregation>([]);
  readonly savingIds = new Set<number>();

  constructor(private congregationsService: CongregationsService, private snackBar: MatSnackBar,
    private fb: FormBuilder, private meetings: MeetingsService,
    private rooms: RoomsService, private data: DataService) {}

  onAdd(): void {
    this.showCreate = !this.showCreate;
  }

  create(): void {
    if (this.form.invalid || this.creating) { this.form.markAllAsTouched(); return; }
    const value = this.form.getRawValue();
    this.creating = true;
    this.congregationsService.create({ ...value, name: value.name.trim(), number: value.number.trim(), weekendTime: value.weekendTime || null, fontColorPublisher: value.fontColorPublisher || null })
      .pipe(finalize(() => this.creating = false)).subscribe({
        next: created => {
          this.dataSource.data = [...this.dataSource.data, ...created];
          this.form.reset({ name: '', number: '', day: 3, hour: '', acctive: true, weekendDay: null, weekendTime: '', fontColorPublisher: '' });
          this.showCreate = false;
          this.snackBar.open('Congregación creada. Las salas y los programas pendientes se generan automáticamente.', 'Cerrar', { duration: 6000 });
        },
        error: error => this.showError(error, 'No se pudo crear la congregación.'),
      });
  }

  runProgramOperation(congregation: Congregation, auxiliary: boolean): void {
    if (this.operationIds.has(congregation.id)) return;
    this.operationIds.add(congregation.id);
    const operation = auxiliary ? this.rooms.createAuxiliaryRoom(congregation.id) : this.meetings.generatePendingPrograms(congregation.id);
    operation.pipe(finalize(() => this.operationIds.delete(congregation.id))).subscribe({
      next: result => {
        this.snackBar.open(result.message, 'Cerrar', { duration: 6000 });
        this.data.refreshPrograms(congregation.id);
        forkJoin({
          programs: this.meetings.getAllProgramsForCongregation(congregation.id).pipe(catchError(() => of(null))),
          rooms: this.rooms.getAllRoomsByCongregation(congregation.id).pipe(catchError(() => of(null))),
        }).subscribe({
          next: ({ programs, rooms }) => {
            if (programs && rooms) this.refreshedCounts[congregation.id] = { programs: programs.length, rooms: rooms.length };
            if (rooms) {
              if (this.editingRooms?.id === congregation.id) this.roomList = rooms;
              this.data.getCongregation$().subscribe(current => {
                if (current?.id === congregation.id) this.data.setRooms(rooms);
              }).unsubscribe();
            }
            if (!programs || !rooms) this.snackBar.open('La operación terminó, pero no se pudieron actualizar todos los datos. Vuelve a consultar la pantalla.', 'Cerrar', { duration: 8000 });
          },
          error: error => this.showError(error, 'La operación terminó, pero no se pudieron actualizar los programas y salas.'),
        });
      },
      error: error => this.showError(error, 'No se pudo completar la operación.'),
    });
  }

  private showError(error: any, fallback: string): void {
    const body = error?.error ?? error;
    const detail = Array.isArray(body?.errors) ? body.errors.map((item: any) => item.message).filter(Boolean).join(' ') : '';
    const message = error?.status === 403 ? (body?.message || 'No tienes permiso para realizar esta operación.') : '';
    this.snackBar.open(detail || message || body?.message || (typeof body === 'string' ? body : fallback), 'Cerrar', { duration: 8000 });
  }

  toggleActivity(congregation: Congregation, event: MatSlideToggleChange): void {
    const acctive = event.checked;
    event.source.checked = congregation.acctive !== false;
    if (acctive && !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(congregation.hour ?? '')) {
      this.snackBar.open('Configura una hora válida antes de activar la generación automática.', 'Cerrar', { duration: 6000 });
      return;
    }
    if (this.savingIds.has(congregation.id)) return;
    this.savingIds.add(congregation.id);
    this.congregationsService.updateActivity(congregation, acctive)
      .pipe(finalize(() => this.savingIds.delete(congregation.id)))
      .subscribe({
        next: (updated) => {
          this.dataSource.data = this.dataSource.data.map(item => item.id === updated.id ? updated : item);
          this.snackBar.open('Estado de la congregación actualizado.', 'Cerrar', { duration: 4500 });
        },
        error: (error) => {
          this.dataSource.data = [...this.dataSource.data];
          this.snackBar.open(error?.error?.message || error?.message || 'No se pudo actualizar el estado.', 'Cerrar', { duration: 4500 });
        },
      });
  }

  ngOnInit() {
    this.congregationsService.getAllCongregations().subscribe(data => {
      this.dataSource.data = data;
    });
  }

  parseDay(day: number){
    const days = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    return days[day === 7 ? 0 : day] || 'Desconocido';
  }
  
  onEdit(congregation: Congregation): void {
    this.congregationsService.getById(congregation.id).subscribe({ next: current => {
      this.editing = current;
      this.editForm.reset({ name: current.name, number: current.number ?? '', day: current.day ?? null, hour: current.hour ?? '',
        midweekDayNext: current.midweekDayNext ?? null, midweekTimeNext: current.midweekTimeNext ?? '', midweekChangeFrom: current.midweekChangeFrom ?? '',
        weekendDay: current.weekendDay ?? null, weekendTime: current.weekendTime ?? '', weekendDayNext: current.weekendDayNext ?? null,
        weekendTimeNext: current.weekendTimeNext ?? '', weekendChangeFrom: current.weekendChangeFrom ?? '',
        fontColorPublisher: current.fontColorPublisher ?? '', acctive: current.acctive !== false });
    }, error: error => this.showError(error, 'No se pudo cargar la congregación.') });
  }

  saveEdit(): void {
    if (!this.editing || this.editForm.invalid || this.savingIds.has(this.editing.id)) { this.editForm.markAllAsTouched(); return; }
    const value = this.editForm.getRawValue();
    if ((value.midweekDayNext != null) !== Boolean(value.midweekChangeFrom) || (value.midweekTimeNext && value.midweekDayNext == null)) {
      this.snackBar.open('El cambio entre semana requiere día y fecha; la hora nueva es opcional.', 'Cerrar', { duration: 6000 }); return;
    }
    if (Boolean(value.weekendDayNext) !== Boolean(value.weekendChangeFrom) || (value.weekendTimeNext && !value.weekendDayNext)) {
      this.snackBar.open('El cambio programado requiere día y fecha; la hora nueva es opcional.', 'Cerrar', { duration: 6000 }); return;
    }
    if (value.acctive && !value.hour) { this.snackBar.open('Indica una hora para generar programas.', 'Cerrar', { duration: 6000 }); return; }
    const id = this.editing.id;
    const request = { id, name: value.name!.trim(), number: value.number || null, day: value.day, hour: value.hour || null,
      midweekDayNext: value.midweekDayNext, midweekTimeNext: value.midweekTimeNext || null, midweekChangeFrom: value.midweekChangeFrom || null,
      weekendDay: value.weekendDay, weekendTime: value.weekendTime || null, weekendDayNext: value.weekendDayNext,
      weekendTimeNext: value.weekendTimeNext || null, weekendChangeFrom: value.weekendChangeFrom || null,
      fontColorPublisher: value.fontColorPublisher || null, acctive: value.acctive } as unknown as Congregation;
    this.savingIds.add(id);
    this.congregationsService.update(request).pipe(finalize(() => this.savingIds.delete(id))).subscribe({ next: updated => {
      this.dataSource.data = this.dataSource.data.map(item => item.id === id ? updated : item);
      this.data.getCongregation$().pipe(take(1)).subscribe(current => { if (current?.id === id) {
        localStorage.setItem('congregation', JSON.stringify(updated));
        this.data.setCongregation(updated);
      } });
      this.data.refreshPrograms(id);
      this.editing = null;
      this.snackBar.open('Congregación actualizada. Los horarios existentes no se recalculan automáticamente.', 'Cerrar', { duration: 7000 });
    }, error: error => this.showError(error, 'No se pudo actualizar la congregación.') });
  }

  recalculate(congregation: Congregation): void {
    if (this.recalculateDate.invalid || this.operationIds.has(congregation.id)) { this.recalculateDate.markAsTouched(); return; }
    if (!confirm('Se sobrescribirán los horarios existentes desde la semana indicada, incluidos los ajustados manualmente. ¿Continuar?')) return;
    this.operationIds.add(congregation.id);
    this.congregationsService.recalculate(congregation.id, this.recalculateDate.value).pipe(finalize(() => this.operationIds.delete(congregation.id)))
      .subscribe({ next: message => { this.data.refreshPrograms(congregation.id); this.snackBar.open(message, 'Cerrar', { duration: 6000 }); }, error: error => this.showError(error, 'No se pudieron recalcular los horarios.') });
  }

  openRooms(congregation: Congregation): void {
    this.editingRooms = congregation; this.roomId = null; this.roomForm.reset(); this.loadRooms();
  }

  loadRooms(): void {
    if (!this.editingRooms) return;
    const id = this.editingRooms.id;
    this.rooms.getAllRoomsByCongregation(id).subscribe({ next: rooms => {
      if (this.editingRooms?.id !== id) return;
      this.roomList = rooms;
      this.data.getCongregation$().subscribe(current => { if (current?.id === id) this.data.setRooms(rooms); }).unsubscribe();
    }, error: error => this.showError(error, 'No se pudieron cargar las salas.') });
  }

  editRoom(room: Room): void { this.roomId = room.id; this.roomForm.setValue({ code: room.room }); }

  saveRoom(): void {
    if (!this.editingRooms || this.roomForm.invalid || this.roomSaving) { this.roomForm.markAllAsTouched(); return; }
    const value = this.roomForm.getRawValue();
    if (!this.roomId && value.code!.trim().toUpperCase() === 'B') {
      this.runProgramOperation(this.editingRooms, true);
      this.roomForm.reset();
      return;
    }
    this.roomSaving = true;
    this.rooms.save({ ...(this.roomId ? { id: this.roomId } : {}), room: value.code!.trim().toUpperCase(), congregation: { id: this.editingRooms.id } })
      .pipe(finalize(() => this.roomSaving = false)).subscribe({ next: () => { this.roomId = null; this.roomForm.reset(); this.loadRooms(); }, error: error => this.showError(error, 'No se pudo guardar la sala.') });
  }

  deleteRoom(room: Room): void {
    if (this.roomSaving || !confirm(`¿Eliminar la sala ${room.room}? Las asignaciones existentes conservarán su código.`)) return;
    this.roomSaving = true;
    this.rooms.delete(room.id).pipe(finalize(() => this.roomSaving = false)).subscribe({ next: () => { this.roomId = null; this.roomForm.reset(); this.loadRooms(); }, error: error => this.showError(error, 'No se pudo eliminar la sala.') });
  }
}
