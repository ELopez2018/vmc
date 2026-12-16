import { Component, DestroyRef, inject, OnInit } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { SemanasMock } from "./mocks/semanas.mock";
import { MeetingsService } from "../../core/services/meetings/meetings.service";
import { Meeting, Program, Publisher, WeeklyProgram } from "src/app/core/interfaces/reuniones.interface";
import { Utils } from "src/app/shared/Utils";
import { ModalService } from "src/app/core/services/modal/modal.service";
import { DataService } from "../../core/services/data/data.service";
import { Congregation } from "../../core/interfaces/reuniones.interface";
import { AssignmentService } from "src/app/core/services/assignment/assignment.service";
import { AssignmentType } from "src/app/core/enums/assignments.enums";
import { SectionMeeting } from "../../core/enums/meetings.enums";
import { LoaderService } from "src/app/core/services/loader/loader.service";
import { ProgramPdf } from "src/app/core/interfaces/print-pdf.interface";
import { MEETING_PARTS, MeetingRoom, ModalResult, ProgramChangeType, WeeklyProgramChangeType } from "src/app/core/constants/program.constants";
import { Subject } from "rxjs";
import { takeUntil } from "rxjs/operators";
import { environment } from "src/environments/environment";
import { includesMeetingPartTitle } from "./components/programs/program-assignment.util";
import { teachingAssignmentType } from "src/app/core/utils/assignment-eligibility.util";
import { programViewForRoom } from "./components/programs/program-room-view.util";

interface StoredDateFilter {
  fechaDesde: string;
  fechaHasta: string;
}

@Component({
  selector: "vmc-entre-semana",
  templateUrl: "./entre-semana.component.html",
  styleUrls: ["./entre-semana.component.scss"],
  standalone: false,
})
export class EntreSemanaComponent implements OnInit {
  private readonly dateFilterStorageKey = "vmc.weeks.date-filter";
  private readonly destroyRef = inject(DestroyRef);
  private readonly pageSize = environment.pagination.programsPageSize;
  private readonly requestedPages = new Set<number>();
  private readonly loadedPages = new Map<number, Program[]>();
  private readonly cancelInitialProgramLoad$ = new Subject<void>();
  private searchRequestId = 0;
  private initialized = false;
  private loadedCongregationId: number | null = null;
  public readonly meetingRoom = MeetingRoom;
  private programList: Program[] = [];
  public semanas: Program[] = [];
  public semanasSalaAuxiliar: Program[] = [];
  public porAsignar = "por asignar";
  public congregation = {} as Congregation;
  public assignmentType: string = "";
  public superintendente!: Publisher;
  public showSpinner = false;
  private meetingDay = 1;
  public semanasAllRooms: ProgramPdf[] = [];
  public semanasSalaPrincipalVista: ProgramPdf[] = [];
  public semanasSalaAuxiliarVista: ProgramPdf[] = [];
  public hasStoredDateFilter = false;
  public selectedRoomTab = 0;
  public hasAuxiliaryRoom = false;
  loaderService = inject(LoaderService);
  constructor(
    private meetingsService: MeetingsService,
    private modalService: ModalService,
    private dataService: DataService,
    private assignmentService: AssignmentService,
  ) {
    this.loaderService.hideMatspinner();
    this.dataService.getPublisher().subscribe((data) => {
      this.superintendente = data;
    });

    this.dataService.getCongregation$().subscribe((data) => {
      if (!this.isValidCongregation(data)) {
        return;
      }

      this.congregation = data;
      this.meetingDay = data.day;

      if (this.initialized) {
        this.initializeProgramsForCongregation();
      }
    });
  }
  ngOnInit(): void {
    this.dataService.getRooms$().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(rooms => {
      this.hasAuxiliaryRoom = rooms.some(room => room.room?.trim().toUpperCase() === MeetingRoom.AUXILIARY);
      if (!this.hasAuxiliaryRoom && this.selectedRoomTab === 2) this.selectedRoomTab = 0;
    });
    this.dataService.getProgramsRefresh$().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(id => {
      if (id !== this.congregation?.id) return;
      this.cancelInitialProgramLoad$.next();
      this.searchRequestId++;
      this.loadedCongregationId = null;
      this.initializeProgramsForCongregation();
    });
    this.initialized = true;
    this.initializeProgramsForCongregation();
  }

  private initializeProgramsForCongregation(): void {
    if (!this.isValidCongregation(this.congregation) || this.loadedCongregationId === this.congregation.id) {
      return;
    }

    this.loadedCongregationId = this.congregation.id;
    this.semanas = [];
    this.semanasAllRooms = [];
    this.updateRoomViews([]);
    this.programList = [];
    this.requestedPages.clear();
    this.loadedPages.clear();
    this.loaderService.showMatspinner();
    const storedDateFilter = this.readStoredDateFilter();
    this.hasStoredDateFilter = storedDateFilter !== null;

    if (storedDateFilter) {
      this.consultar(storedDateFilter, false);
      return;
    }

    this.getPrograms();
  }

  getPrograms(page = environment.pagination.initialPage): void {
    if (!this.isValidCongregation(this.congregation)) {
      this.loaderService.hideMatspinner();
      return;
    }

    if (this.requestedPages.has(page)) {
      return;
    }

    this.requestedPages.add(page);
    this.meetingsService
      .getWeeksValids(this.congregation.id, page, this.pageSize)
      .pipe(takeUntil(this.cancelInitialProgramLoad$), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => this.onSuccess(data, page),
        error: this.onError.bind(this),
      });
  }

  onSuccess(data: Program[], page: number): void {
    this.loadedPages.set(page, data);
    this.refreshProgramsFromLoadedPages();
    this.hideInitialLoaderIfReady(page, data);

    if (localStorage.getItem("week")) {
      this.filterByWeekNumber(parseInt(localStorage.getItem("week") ?? ""));
    }

    // El nuevo endpoint puede devolver más registros que el `size` solicitado.
    // Mientras haya una página completa (o mayor) se continúa precargando.
    if (data.length >= this.pageSize) {
      this.getPrograms(page + 1);
    }
  }

  private refreshProgramsFromLoadedPages(): void {
    const loadedPrograms = [...this.loadedPages.entries()].sort(([currentPage], [nextPage]) => currentPage - nextPage).flatMap(([, programs]) => programs);

    this.programList = loadedPrograms;
    this.semanas = [...this.programList];
    this.semanasAllRooms = this.dataService.makePDfVersion([...this.programList]);
    this.updateRoomViews(this.programList);
    this.semanasSalaAuxiliar = [...this.filterWeekByRoom(MeetingRoom.AUXILIARY, this.programList)];
    this.dataService.setMeeting([...this.programList]);
  }

  private updateRoomViews(programs: Program[]): void {
    this.semanasSalaPrincipalVista = programViewForRoom(programs, MeetingRoom.MAIN);
    this.semanasSalaAuxiliarVista = programViewForRoom(programs, MeetingRoom.AUXILIARY);
  }

  private hideInitialLoaderIfReady(page: number, data: Program[]): void {
    // La primera respuesta ya permite pintar la pantalla. No se debe mantener
    // el modal esperando una segunda página, pues el contrato nuevo puede
    // devolver un tamaño distinto al solicitado.
    if (page === environment.pagination.initialPage || data.length < this.pageSize) {
      this.loaderService.hideMatspinner();
    }
  }

  onError(error: any) {
    console.error(error);
    this.loaderService.hideMatspinner();
  }

  showDayOfMeeting(fechaSemana: string) {
    return Utils.showDayOfMeeting(fechaSemana, this.meetingDay);
  }

  adapterTime(dateTime: any) {
    return Utils.adapterTime(dateTime);
  }

  filter(weeks: Meeting[]) {
    return weeks.filter((week) => Utils.showFirstDateOfWeek(week.week));
  }

  getDataFromJW() {
    this.meetingsService.getUpdateWeeksFromJW().subscribe((data) => {});
  }

  changeProgram(item: Program, type: string) {
    switch (type) {
      case ProgramChangeType.START_TIME_OPENING_SONG:
        this.modalService
          .selectedHour(item.startTimeOpeningSong)
          .then((data) => {
            if (data === ModalResult.CLOSE) {
              return;
            }
            item.startTimeOpeningSong = data;
            this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {
              console.info(data);
            });
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case ProgramChangeType.START_TIME_INTRO:
        this.modalService
          .selectedHour(item.startTimeIntro)
          .then((data) => {
            if (data === ModalResult.CLOSE) {
              return;
            }
            item.startTimeIntro = data;
            this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {
              console.info(data);
            });
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case ProgramChangeType.START_TIME_INTERMEDIATE_SONG:
        this.modalService
          .selectedHour(item.startTimeIntermediateSong)
          .then((data) => {
            if (data === ModalResult.CLOSE) {
              return;
            }
            item.startTimeIntermediateSong = data;
            this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {
              console.info(data);
            });
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case ProgramChangeType.START_TIME_CONCLUSION_WORDS:
        this.modalService
          .selectedHour(item.startTimeConclusionWords)
          .then((data) => {
            if (data === ModalResult.CLOSE) {
              return;
            }
            item.startTimeConclusionWords = data;
            this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {
              console.info(data);
            });
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case ProgramChangeType.START_TIME_FINAL_SONG:
        this.modalService
          .selectedHour(item.startTimeFinalSong)
          .then((data) => {
            if (data === ModalResult.CLOSE) {
              return;
            }
            item.startTimeFinalSong = data;
            this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {});
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case AssignmentType.OPENING_PRAYER:
        this.modalService
          .assignPublisherProgram(item, AssignmentType.OPENING_PRAYER)
          .then((data) => {
            item.openingPrayer = data;
            this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {});
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case AssignmentType.FINAL_PRAYER:
        this.modalService
          .assignPublisherProgram(item, AssignmentType.FINAL_PRAYER)
          .then((data) => {
            item.finalPrayer = data;
            this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {});
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case AssignmentType.PRESIDENT:
        this.modalService
          .assignPublisherProgram(item, AssignmentType.PRESIDENT)
          .then((data) => {
            item.president = data;
            this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {
              console.info(data);
            });
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case AssignmentType.ASSISTANT_ADVISER:
        this.modalService
          .assignPublisherProgram(item, AssignmentType.ASSISTANT_ADVISER)
          .then((data) => {
            item.assistantAdviser = data;
            this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {
              console.info(data);
            });
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case ProgramChangeType.OPENING_SONG:
        this.modalService
          .changeSong(item, item.meeting.openingSong)
          .then((data) => {
            item.meeting.openingSong = data;
            this.meetingsService.updateMeeting(item.meeting).subscribe((data) => {
              console.info(data);
            });
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case ProgramChangeType.INTERMEDIATE_SONG:
        this.modalService
          .changeSong(item, item.meeting.intermediateSong)
          .then((data) => {
            item.meeting.intermediateSong = data;
            this.meetingsService.updateMeeting(item.meeting).subscribe((data) => {
              console.info(data);
            });
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case ProgramChangeType.FINAL_SONG:
        this.modalService
          .changeSong(item, item.meeting.finalSong)
          .then((data) => {
            item.meeting.finalSong = data;
            this.meetingsService.updateMeeting(item.meeting).subscribe((data) => {
              console.info(data);
            });
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      default:
        break;
    }
  }

  selectAssignmentType(item: WeeklyProgram, type: string) {
    const persistedType = teachingAssignmentType(item.assignment, type === WeeklyProgramChangeType.ASSISTANT || type === WeeklyProgramChangeType.ASSISTANT_B);
    if (persistedType !== undefined) {
      this.assignmentType = persistedType;
      return;
    }
    switch (item.assignment.number) {
      case 1:
        this.assignmentType = AssignmentType.ASSIGNMENT_1;
        break;
      case 2:
        this.assignmentType = AssignmentType.ASSIGNMENT_2;
        break;
      case 3:
        this.assignmentType = AssignmentType.ASSIGNMENT_3;
        break;
      default:
        this.assignmentType = this.selectAssignmentTypeByTitle(item.assignment.title);

        if (this.assignmentType === AssignmentType.WHAT_WOULD_YOU_SAY) {
          this.assignmentType = this.resolveWhatWouldYouSayAssignmentType(type);
        } else if (type === WeeklyProgramChangeType.ASSISTANT && this.assignmentType === AssignmentType.CONGREGATION_BIBLE_STUDY) {
          this.assignmentType = AssignmentType.CONGREGATION_BIBLE_STUDY_READER;
        } else if (type === WeeklyProgramChangeType.ASSISTANT && this.assignmentType !== AssignmentType.CONGREGATION_BIBLE_STUDY) {
          this.assignmentType += "Assistant";
        }
    }
  }
  selectAssignmentTypeByTitle(title: string) {
    if (title.includes(MEETING_PARTS.WHAT_HE_DID)) {
      return AssignmentType.WHAT_HE_DID;
    }
    if (title.includes(MEETING_PARTS.IMITATE)) {
      return AssignmentType.IMITATE;
    }
    if (title.includes(MEETING_PARTS.STARTING_A_CONVERSATION)) {
      return AssignmentType.STARTING_A_CONVERSATION;
    }
    if (title.includes(MEETING_PARTS.FOLLOWING_UP)) {
      return AssignmentType.FOLLOWING_UP;
    }
    if (includesMeetingPartTitle(title, MEETING_PARTS.EXPLAINING_YOUR_BELIEFS)) {
      return AssignmentType.EXPLAINING_YOUR_BELIEFS;
    }
    if (this.isWhatWouldYouSayTitle(title)) {
      return AssignmentType.WHAT_WOULD_YOU_SAY;
    }
    if (title.includes(MEETING_PARTS.MAKING_DISCIPLES)) {
      return AssignmentType.MAKING_DISCIPLES;
    }
    if (title.includes(MEETING_PARTS.CONGREGATION_BIBLE_STUDY)) {
      return AssignmentType.CONGREGATION_BIBLE_STUDY;
    }
    if (title.includes(MEETING_PARTS.LOCAL_NEEDS)) {
      return AssignmentType.LOCAL_NEEDS;
    }
    return "";
  }

  private isWhatWouldYouSayTitle(title: string): boolean {
    return includesMeetingPartTitle(title, MEETING_PARTS.WHAT_WOULD_YOU_SAY);
  }

  private resolveWhatWouldYouSayAssignmentType(type: string): AssignmentType {
    return type === WeeklyProgramChangeType.ASSISTANT || type === WeeklyProgramChangeType.ASSISTANT_B
      ? AssignmentType.WHAT_WOULD_YOU_SAY_ASSISTANT
      : AssignmentType.WHAT_WOULD_YOU_SAY;
  }

  changeWeeklyProgram(item: WeeklyProgram, type: string) {
    if (
      item.assignment.sectionMeeting.includes(SectionMeeting.NUESTRA_VIDA_CRISTIANA) &&
      !item.assignment.title.includes(MEETING_PARTS.CONGREGATION_BIBLE_STUDY) &&
      !item.assignment.title.includes(MEETING_PARTS.LOCAL_NEEDS)
    ) {
      this.assignmentType = AssignmentType.OTHER_PART_LIVING_AS_CHRISTIANS;
    } else {
      this.selectAssignmentType(item, type);
    }

    switch (type) {
      case WeeklyProgramChangeType.RESPONSIBLE:
        this.modalService
          .assignPublisherWeeklyProgram(item, this.assignmentType, "responsible", item.room)
          .then((data) => {
            item.responsible = data;
            this.meetingsService.saveOrUpdateWeeklyProgram(item).subscribe((data) => {
              console.log("saved responsible", data);
            });
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case WeeklyProgramChangeType.ASSISTANT:
        this.modalService
          .assignPublisherWeeklyProgram(item, this.assignmentType, "assistant", item.room)
          .then((data) => {
            item.assistant = data;
            this.meetingsService.saveOrUpdateWeeklyProgram(item).subscribe((data) => {
              console.log("saved assistant", data);
            });
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case WeeklyProgramChangeType.START_TIME:
        this.modalService
          .selectedHour(item.startTime)
          .then((data) => {
            if (data === ModalResult.CLOSE) {
              return;
            }
            console.log("startTime", data);
            item.startTime = data;
            this.meetingsService.saveOrUpdateWeeklyProgram(item).subscribe((data) => {
              console.log("saved startTime", data);
            });
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case WeeklyProgramChangeType.TITLE:
        this.modalService
          .setTitleAndTime(item)
          .then((data) => {
            item = data;
            this.assignmentService.updateAssignment(item.assignment).subscribe((data) => {
              console.log("saved setTitleAndTime", data);
            });
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      default:
        break;
    }
  }
  addAssign(item: Program, sectionMeeting: string) {
    console.log(item, sectionMeeting);
    this.modalService.AddAssignment(item, sectionMeeting);
  }

  filterWeekByRoom(room: string, weeks: Program[]) {
    return weeks.filter((i) => {
      return i.weeklyPrograms.filter((b) => b.room == room)?.length > 0;
    });
  }
  select() {
    this.semanasSalaAuxiliar = this.semanasSalaAuxiliar.map((i) => {
      i.weeklyPrograms = i.weeklyPrograms.filter((a) => a.room === MeetingRoom.AUXILIARY);
      return i;
    });
  }

  goToPrint() {
    this.dataService.setMeeting([...this.programList]);
  }
  filterByWeekNumber(event: number) {
    let weeks: Program[] = [...this.programList];
    if (event == 0) {
      weeks = [...this.programList];
    } else {
      weeks = weeks.filter((week) => week.meeting.weekNumber === event);
    }
    this.semanas = this.filterWeekByRoom(MeetingRoom.MAIN, weeks);
    this.semanasSalaAuxiliar = [...this.filterWeekByRoom(MeetingRoom.AUXILIARY, weeks)];
    this.semanasAllRooms = this.dataService.makePDfVersion([...weeks]);
    this.updateRoomViews(weeks);
    this.dataService.setMeeting([...weeks]);
  }

  consultar($event: { fechaDesde: any; fechaHasta: any }, persistFilter = true) {
    if (!this.isValidCongregation(this.congregation)) {
      return;
    }

    const dateFilter = this.normalizeDateFilter($event);

    if (!dateFilter) {
      this.modalService.errorHandler("Selecciona una fecha inicial y una fecha final validas.", "Filtro de fechas");
      return;
    }

    if (persistFilter) {
      this.storeDateFilter(dateFilter);
    }

    this.cancelInitialProgramLoad$.next();
    const requestId = ++this.searchRequestId;

    this.loaderService.showMatspinner();
    this.requestedPages.clear();
    this.loadedPages.clear();
    this.programList = [];
    this.semanas = [];
    this.semanasSalaAuxiliar = [];
    this.semanasAllRooms = [];
    this.updateRoomViews([]);
    this.dataService.setMeeting([]);

    this.meetingsService
      .getProgramsByDateRange(dateFilter.fechaDesde, dateFilter.fechaHasta, this.congregation.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          if (requestId !== this.searchRequestId) {
            return;
          }

          this.programList = [...data];
          this.semanas = [...data];
          this.semanasSalaAuxiliar = [...this.filterWeekByRoom(MeetingRoom.AUXILIARY, data)];
          this.semanasAllRooms = this.dataService.makePDfVersion(data);
          this.updateRoomViews(data);
          this.dataService.setMeeting([...data]);
          this.loaderService.hideMatspinner();
        },
        error: (error) => {
          if (requestId !== this.searchRequestId) {
            return;
          }

          console.error(error);
          this.loaderService.hideMatspinner();
          this.modalService.errorHandler("No se han podido obtener los programas", "Error");
        },
      });
  }

  clearDateFilter(): void {
    localStorage.removeItem(this.dateFilterStorageKey);
    this.hasStoredDateFilter = false;
    this.cancelInitialProgramLoad$.next();
    this.searchRequestId++;
    this.requestedPages.clear();
    this.loadedPages.clear();
    this.programList = [];
    this.semanas = [];
    this.semanasSalaAuxiliar = [];
    this.semanasAllRooms = [];
    this.updateRoomViews([]);
    this.dataService.setMeeting([]);
    this.loaderService.showMatspinner();
    this.getPrograms();
  }

  private storeDateFilter(dateFilter: StoredDateFilter): void {
    localStorage.setItem(this.dateFilterStorageKey, JSON.stringify(dateFilter));
    this.hasStoredDateFilter = true;
  }

  private readStoredDateFilter(): StoredDateFilter | null {
    const storedValue = localStorage.getItem(this.dateFilterStorageKey);

    if (!storedValue) {
      return null;
    }

    try {
      const dateFilter = this.normalizeDateFilter(JSON.parse(storedValue));

      if (!dateFilter) {
        localStorage.removeItem(this.dateFilterStorageKey);
      }

      return dateFilter;
    } catch {
      localStorage.removeItem(this.dateFilterStorageKey);
      return null;
    }
  }

  private normalizeDateFilter(filter: { fechaDesde: unknown; fechaHasta: unknown } | null | undefined): StoredDateFilter | null {
    const fechaDesde = this.normalizeDateValue(filter?.fechaDesde);
    const fechaHasta = this.normalizeDateValue(filter?.fechaHasta);

    if (!fechaDesde || !fechaHasta || fechaHasta < fechaDesde) {
      return null;
    }

    return { fechaDesde, fechaHasta };
  }

  private isValidCongregation(congregation: Congregation | null | undefined): congregation is Congregation {
    return typeof congregation?.id === "number" && Number.isInteger(congregation.id) && congregation.id > 0;
  }

  private normalizeDateValue(value: unknown): string | null {
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return Number.isFinite(new Date(`${value}T00:00:00`).getTime()) ? value : null;
    }

    const date = value instanceof Date ? value : new Date(value as string | number);

    if (!Number.isFinite(date.getTime())) {
      return null;
    }

    const year = date.getFullYear();
    const month = (date.getMonth() + 1).toString().padStart(2, "0");
    const day = date.getDate().toString().padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
}
