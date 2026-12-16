import { CommonModule } from "@angular/common";
import { Component, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges, TemplateRef } from "@angular/core";
import { NgbModal, NgbModalRef } from "@ng-bootstrap/ng-bootstrap";
import { AssignmentType } from "src/app/core/enums/assignments.enums";
import { Congregation, Meeting, Program, Publisher, WeeklyProgram, WeeklyProgramUpsertByTitleRequest } from "src/app/core/interfaces/reuniones.interface";
import { DataService } from "src/app/core/services/data/data.service";
import { MeetingsService } from "src/app/core/services/meetings/meetings.service";
import { ModalService } from "src/app/core/services/modal/modal.service";
import { WeeklyProgramService } from "src/app/core/services/weeklyProgram/WeeklyProgram.service";
import { SharedModule } from "src/app/shared/shared.module";
import { Utils } from "src/app/shared/Utils";
import { CongregationMock } from "../../mocks/congregation.mock";
import { ModalTitleEnums } from "src/app/core/enums/modal.enums";
import { ModalTypeEnums } from "../../../../core/enums/modal.enums";
import { ProgramPdf, WeeklyProgramPdF } from "src/app/core/interfaces/print-pdf.interface";
import Swal from "sweetalert2";
import { ProgramFiltersComponent } from "src/app/shared/components/program-filters/program-filters.component";
import { ProgramWeekComponent } from "./components/program-week/program-week.component";
import { ADMIN_EMAIL, MEETING_PARTS, MeetingRoom, ModalResult, ProgramChangeType, WeeklyProgramChangeType } from "src/app/core/constants/program.constants";
import { SectionMeeting } from "src/app/core/enums/meetings.enums";
import { includesMeetingPartTitle, isCongregationBibleStudyAssignment, isSpeechAssignment, normalizeProgramTitle } from "./program-assignment.util";
import { assignmentAssistantRestriction, isExplainingBeliefsSpeechAssignment, teachingAssignmentType } from "src/app/core/utils/assignment-eligibility.util";
import { forkJoin, map, Observable, of, switchMap, tap, throwError } from "rxjs";
import { WeeklyProgramUpdateRequest } from "src/app/core/interfaces/weekly-programs.interface";
import { AssistantAssignmentRequest } from "src/app/core/interfaces/assignment-balancing.interface";

type WeeklyPublisherField = "responsible" | "assistant";
type PdfPublisherField = WeeklyPublisherField | "responsibleB" | "assistantB";

interface WeeklyPublisherTarget {
  room: MeetingRoom;
  field: WeeklyPublisherField;
  viewField: PdfPublisherField;
  modalType: WeeklyProgramChangeType;
}

@Component({
  selector: "vmc-programs",
  templateUrl: "./programs.component.html",
  styleUrls: ["./programs.component.scss"],
  imports: [CommonModule, SharedModule, ProgramFiltersComponent, ProgramWeekComponent],
})
export class ProgramsComponent implements OnInit, OnChanges {
  @Output() public filtrar = new EventEmitter<{ fechaDesde: any; fechaHasta: any }>();
  @Input() public semanas: Program[] = [];
  @Input() public semanasAllRooms: ProgramPdf[] = [];
  @Input() public RoomA = false;
  @Input() public room = MeetingRoom.MAIN;
  @Input() public readOnly = false;
  @Input() public collapseSourcesByDefault = false;
  porAsignar = "por asignar";
  isAdmin = false;
  hasAuxiliaryRoom = false;
  public congregation: Congregation = CongregationMock;
  public assignmentType: string = "";
  public superintendente!: Publisher;
  public showSpinner = false;
  public meetingDay = 1;
  fechaHasta: any;
  fechaDesde: any;
  constructor(
    private meetingsService: MeetingsService,
    private modalService: ModalService,
    private dataService: DataService,
    private weeklyProgramService: WeeklyProgramService,
    private ngbModal: NgbModal,
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes["semanas"] && !this.readOnly) {
      this.updateWeeksForPrint();
    }
  }

  ngOnInit(): void {
    this.dataService.getRooms$().subscribe((rooms) => {
      this.hasAuxiliaryRoom = rooms.some((room) => room.room?.trim().toUpperCase() === MeetingRoom.AUXILIARY);
    });
    this.dataService.getPublisher().subscribe((data) => {
      this.superintendente = data;
      this.isAdmin = data.email === ADMIN_EMAIL;
    });

    this.dataService.getCongregation$().subscribe((data) => {
      this.congregation = data;
      this.meetingDay = data.day;
    });
    if (!this.readOnly) this.updateWeeksForPrint();
  }

  private updateWeeksForPrint(): void {
    this.semanasAllRooms = this.dataService.makePDfVersion(this.semanas);
  }

  showDayOfMeeting(fechaSemana: any) {
    return Utils.showDayOfMeeting(fechaSemana, this.meetingDay);
  }

  adapterTime(dateTime: any) {
    return Utils.adapterTime(dateTime);
  }

  private saveWeeklyProgram(weeklyProgram: WeeklyProgram) {
    return this.weeklyProgramService.upsertByTitle(this.mapWeeklyProgramUpsertByTitleRequest(weeklyProgram)).pipe(
      tap((savedPrograms) => {
        for (const saved of savedPrograms) {
          const program = this.semanas.find((week) => week.id === saved.program);
          const stored = program?.weeklyPrograms.find((row) => row.id === saved.id);
          if (stored) {
            Object.assign(stored, saved, { assignment: { ...stored.assignment, ...saved.assignment } });
          } else if (program) {
            program.weeklyPrograms = [...program.weeklyPrograms, saved];
          }
        }
        this.updateWeeksForPrint();
      }),
    );
  }

  private updateWeeklyProgram(weeklyProgram: WeeklyProgram): Observable<WeeklyProgram> {
    const program = this.findProgramForItem(weeklyProgram);
    const programId = weeklyProgram.program ?? program?.id;
    // Una sala aún no creada puede obtener el assignmentId de la fila de la otra sala.
    const sourceId = weeklyProgram.id ?? program?.weeklyPrograms.find((row) =>
      row.id != null && this.matchesAssignment(row.assignment, weeklyProgram.assignment))?.id;
    const context$ = weeklyProgram.assignment?.id != null && programId != null
      ? of({ assignmentId: weeklyProgram.assignment.id, programId })
      : sourceId == null
        ? throwError(() => new Error("No se pudo identificar la asignación y su programa. Vuelve a cargar la semana."))
        : this.weeklyProgramService.findById(sourceId).pipe(
          map((stored) => {
            const assignmentId = weeklyProgram.assignment?.id ?? stored.assignment?.id;
            const resolvedProgramId = programId ?? stored.programId;

            if (assignmentId == null) {
              throw new Error("No se pudo obtener el assignmentId de la asignación semanal.");
            }

            if (resolvedProgramId == null) {
              throw new Error("No se pudo obtener el programId de la asignación semanal.");
            }
            return { assignmentId, programId: resolvedProgramId };
          }),
        );

    return context$.pipe(
      switchMap((context) => this.saveWeeklyProgramUpdate({ ...weeklyProgram, program: context.programId }, context.assignmentId)),
    );
  }

  private saveWeeklyProgramUpdate(weeklyProgram: WeeklyProgram, assignmentId: number): Observable<WeeklyProgram> {
    const request: WeeklyProgramUpdateRequest = {
      id: weeklyProgram.id,
      assignmentId,
      responsibleId: weeklyProgram.responsible?.id ?? null,
      assistantId: weeklyProgram.assistant?.id ?? null,
      congregationId: weeklyProgram.congregation?.id ?? null,
      programId: weeklyProgram.program,
      startTime: this.mapTimeToSaveRequest(weeklyProgram.startTime),
      room: weeklyProgram.room?.trim().toUpperCase() || null,
      notificationSentAt: this.mapNotificationDateTime(weeklyProgram.notificationSentAt),
    };

    const saved$ = weeklyProgram.id == null
      ? this.weeklyProgramService.create(request)
      : this.weeklyProgramService.updateById(weeklyProgram.id, request);
    return saved$.pipe(
      map((saved) => ({
        ...weeklyProgram,
        id: saved.id,
        // El DTO resumido no incluye meeting ni showTips: conservar el contexto
        // necesario para volver a abrir el selector tras guardar al responsable.
        assignment: { ...weeklyProgram.assignment, id: assignmentId, ...saved.assignment },
        responsible: saved.responsible,
        assistant: saved.assistant,
        congregation: saved.congregation ? { ...weeklyProgram.congregation, ...saved.congregation } : weeklyProgram.congregation,
        program: saved.programId ?? request.programId,
        startTime: saved.startTime,
        room: saved.room ?? "",
        notificationSentAt: saved.notificationSentAt,
      }) as WeeklyProgram),
    );
  }

  private mapWeeklyProgramUpsertByTitleRequest(weeklyProgram: WeeklyProgram): WeeklyProgramUpsertByTitleRequest {
    return {
      weeklyProgramId: weeklyProgram.id,
      programId: weeklyProgram.program ?? this.findProgramForItem(weeklyProgram)?.id,
      congregationId: weeklyProgram.congregation.id,
      title: weeklyProgram.assignment.title,
      number: weeklyProgram.assignment.number,
      sectionMeeting: weeklyProgram.assignment.sectionMeeting,
      time: weeklyProgram.assignment.time,
      timeType: weeklyProgram.assignment.timeType,
      showTips: weeklyProgram.assignment.showTips,
      responsibleId: weeklyProgram.responsible?.id ?? null,
      assistantId: weeklyProgram.assistant?.id ?? null,
      startTime: this.mapTimeToSaveRequest(weeklyProgram.startTime),
      room: weeklyProgram.room,
    };
  }

  private mapTimeToSaveRequest(time: unknown): string | null {
    if (!time) {
      return null;
    }

    if (Array.isArray(time)) {
      const [hours, minutes, seconds = 0] = time;

      return `${this.padTimeSegment(hours)}:${this.padTimeSegment(minutes)}:${this.padTimeSegment(seconds)}`;
    }

    if (typeof time === "string") {
      const [hours = "00", minutes = "00", seconds = "00"] = time.split(":");

      return `${this.padTimeSegment(hours)}:${this.padTimeSegment(minutes)}:${this.padTimeSegment(seconds)}`;
    }

    return null;
  }

  private padTimeSegment(value: unknown): string {
    return Number(value ?? 0)
      .toString()
      .padStart(2, "0");
  }

  filter(weeks: Meeting[]) {
    return weeks.filter((week) => Utils.showFirstDateOfWeek(week.week));
  }
  getDataFromJW() {
    this.meetingsService.getUpdateWeeksFromJW().subscribe((data) => {});
  }

  changeProgram(program: Program, type: string) {
    if (this.readOnly) return;
    console.log("changeProgram");
    let item = this.filterProgram(program) ?? program;
    switch (type) {
      case ProgramChangeType.START_TIME_OPENING_SONG:
        this.modalService
          .selectedHour(item.startTimeOpeningSong)
          .then((data) => {
            if (data === ModalResult.CLOSE) {
              return;
            }
            item.startTimeOpeningSong = data;
            program.startTimeOpeningSong = data;
            this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {});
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
            program.startTimeIntro = data;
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
            program.startTimeIntermediateSong = data;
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
            program.startTimeConclusionWords = data;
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
            program.startTimeFinalSong = data;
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
            if (data === ModalResult.CLOSE) {
              return;
            }
            if (data) {
              item.openingPrayer = data;
              program.openingPrayer = data;
              this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {});
              return;
            }
            if (data == null) {
              Swal.fire({
                title: "¿Estás seguro?",
                text: `Esta a punto de borrar la oración inicial del programa semanal`,
                icon: "warning",
                showCancelButton: true,
                confirmButtonColor: "#3085d6",
                cancelButtonColor: "#d33",
                confirmButtonText: "Sí, bórralo!",
              }).then((result) => {
                if (result.isConfirmed) {
                  item.openingPrayer = data;
                  program.openingPrayer = data;
                  this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {});
                }
              });
            }
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case AssignmentType.FINAL_PRAYER:
        this.modalService
          .assignPublisherProgram(item, AssignmentType.FINAL_PRAYER)
          .then((data) => {
            if (data === ModalResult.CLOSE) {
              return;
            }
            if (data) {
              item.finalPrayer = data;
              program.finalPrayer = data;
              this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {});
              return;
            }
            if (data == null) {
              Swal.fire({
                title: "¿Estás seguro?",
                text: `Esta a punto de borrar la oración final del programa semanal`,
                icon: "warning",
                showCancelButton: true,
                confirmButtonColor: "#3085d6",
                cancelButtonColor: "#d33",
                confirmButtonText: "Sí, bórralo!",
              }).then((result) => {
                if (result.isConfirmed) {
                  item.finalPrayer = data;
                  program.finalPrayer = data;
                  this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {});
                }
              });
            }
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case AssignmentType.PRESIDENT:
        this.modalService
          .assignPublisherProgram(item, AssignmentType.PRESIDENT)
          .then((data) => {
            if (data === ModalResult.CLOSE) {
              return;
            }
            if (data) {
              item.president = data;
              program.president = data;
              this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {
                console.info(data);
              });
              return;
            }
            if (data == null) {
              Swal.fire({
                title: "¿Estás seguro?",
                text: `Esta a punto de borrar el presidente del programa semanal`,
                icon: "warning",
                showCancelButton: true,
                confirmButtonColor: "#3085d6",
                cancelButtonColor: "#d33",
                confirmButtonText: "Sí, bórralo!",
              }).then((result) => {
                if (result.isConfirmed) {
                  item.president = data;
                  program.president = data;
                  this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {
                    console.info(data);
                  });
                }
              });
            }
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case AssignmentType.ASSISTANT_ADVISER:
        this.modalService
          .assignPublisherProgram(item, AssignmentType.ASSISTANT_ADVISER)
          .then((data) => {
            if (data === ModalResult.CLOSE) {
              return;
            }
            if (data) {
              item.assistantAdviser = data;
              program.assistantAdviser = data;
              this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {
                console.info(data);
              });
              return;
            }
            if (data == null) {
              Swal.fire({
                title: "¿Estás seguro?",
                text: `Esta a punto de borrar el consejero auxiliar del programa semanal`,
                icon: "warning",
                showCancelButton: true,
                confirmButtonColor: "#3085d6",
                cancelButtonColor: "#d33",
                confirmButtonText: "Sí, bórralo!",
              }).then((result) => {
                if (result.isConfirmed) {
                  item.assistantAdviser = data;
                  program.assistantAdviser = data;
                  this.meetingsService.saveOrUpdateProgram(item).subscribe((data) => {
                    console.info(data);
                  });
                }
              });
            }
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case ProgramChangeType.OPENING_SONG:
        this.modalService
          .changeSong(item, item.meeting.openingSong)
          .then((data) => {
            if (data === ModalResult.CLOSE) {
              return;
            }
            if (data) {
              item.meeting.openingSong = data;
              program.meeting.openingSong = data;
              this.meetingsService.updateMeeting(item.meeting).subscribe((data) => {
                console.info(data);
              });
              return;
            }
            if (data == null) {
              Swal.fire({
                title: "¿Estás seguro?",
                text: `Esta a punto de borrar la canción inicial del programa semanal`,
                icon: "warning",
                showCancelButton: true,
                confirmButtonColor: "#3085d6",
                cancelButtonColor: "#d33",
                confirmButtonText: "Sí, bórralo!",
              }).then((result) => {
                if (result.isConfirmed) {
                  item.meeting.openingSong = data;
                  program.meeting.openingSong = data;
                  this.meetingsService.updateMeeting(item.meeting).subscribe((data) => {
                    console.info(data);
                  });
                }
              });
            }
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case ProgramChangeType.INTERMEDIATE_SONG:
        this.modalService
          .changeSong(item, item.meeting.intermediateSong)
          .then((data) => {
            if (data === ModalResult.CLOSE) {
              return;
            }
            if (data) {
              item.meeting.intermediateSong = data;
              program.meeting.intermediateSong = data;
              this.meetingsService.updateMeeting(item.meeting).subscribe((data) => {
                console.info(data);
              });
              return;
            }
            if (data == null) {
              Swal.fire({
                title: "¿Estás seguro?",
                text: `Esta a punto de borrar la canción intermedia del programa semanal`,
                icon: "warning",
                showCancelButton: true,
                confirmButtonColor: "#3085d6",
                cancelButtonColor: "#d33",
                confirmButtonText: "Sí, bórralo!",
              }).then((result) => {
                if (result.isConfirmed) {
                  item.meeting.intermediateSong = data;
                  program.meeting.intermediateSong = data;
                  this.meetingsService.updateMeeting(item.meeting).subscribe((data) => {
                    console.info(data);
                  });
                }
              });
            }
          })
          .catch((data) => {
            console.info(data);
          });
        break;
      case ProgramChangeType.FINAL_SONG:
        this.modalService
          .changeSong(item, item.meeting.finalSong)
          .then((data) => {
            if (data === ModalResult.CLOSE) {
              return;
            }
            if (data) {
              item.meeting.finalSong = data;
              program.meeting.finalSong = data;
              this.meetingsService.updateMeeting(item.meeting).subscribe((data) => {
                console.info(data);
              });
              return;
            }
            if (data == null) {
              Swal.fire({
                title: "¿Estás seguro?",
                text: `Esta a punto de borrar la canción final del programa semanal`,
                icon: "warning",
                showCancelButton: true,
                confirmButtonColor: "#3085d6",
                cancelButtonColor: "#d33",
                confirmButtonText: "Sí, bórralo!",
              }).then((result) => {
                if (result.isConfirmed) {
                  item.meeting.finalSong = data;
                  program.meeting.finalSong = data;
                  this.meetingsService.updateMeeting(item.meeting).subscribe((data) => {
                    console.info(data);
                  });
                }
              });
            }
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
    const persistedType = teachingAssignmentType(item.assignment, this.isAssistantChange(type));
    if (persistedType !== undefined) {
      this.assignmentType = persistedType;
      return;
    }
    if (isSpeechAssignment(item.assignment)) {
      this.assignmentType = AssignmentType.SPEECH;
      return;
    }

    if (isCongregationBibleStudyAssignment(item.assignment)) {
      this.assignmentType = AssignmentType.CONGREGATION_BIBLE_STUDY;
    } else {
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
      }
    }

    if (this.assignmentType === AssignmentType.WHAT_WOULD_YOU_SAY) {
      this.assignmentType = this.resolveWhatWouldYouSayAssignmentType(type);
    } else if (this.isAssistantChange(type) && this.assignmentType === AssignmentType.CONGREGATION_BIBLE_STUDY) {
      this.assignmentType = AssignmentType.CONGREGATION_BIBLE_STUDY_READER;
    } else if (this.isAssistantChange(type) && this.assignmentType !== AssignmentType.CONGREGATION_BIBLE_STUDY) {
      this.assignmentType += "Assistant";
    }
  }

  private mapNotificationDateTime(value: string | number[] | null | undefined): string | null {
    return typeof value === "string" ? value : null;
  }

  private isAssistantChange(type: string): boolean {
    return type === WeeklyProgramChangeType.ASSISTANT || type === WeeklyProgramChangeType.ASSISTANT_B;
  }
  selectAssignmentTypeByTitle(title: string) {
    if (includesMeetingPartTitle(title, MEETING_PARTS.WHAT_HE_DID)) {
      return AssignmentType.WHAT_HE_DID;
    }
    if (includesMeetingPartTitle(title, MEETING_PARTS.IMITATE)) {
      return AssignmentType.IMITATE;
    }
    if (includesMeetingPartTitle(title, MEETING_PARTS.STARTING_A_CONVERSATION)) {
      return AssignmentType.STARTING_A_CONVERSATION;
    }
    if (includesMeetingPartTitle(title, MEETING_PARTS.FOLLOWING_UP)) {
      return AssignmentType.FOLLOWING_UP;
    }
    if (includesMeetingPartTitle(title, MEETING_PARTS.EXPLAINING_YOUR_BELIEFS)) {
      return AssignmentType.EXPLAINING_YOUR_BELIEFS;
    }
    if (this.isWhatWouldYouSayTitle(title)) {
      return AssignmentType.WHAT_WOULD_YOU_SAY;
    }
    if (includesMeetingPartTitle(title, MEETING_PARTS.MAKING_DISCIPLES)) {
      return AssignmentType.MAKING_DISCIPLES;
    }
    if (includesMeetingPartTitle(title, MEETING_PARTS.CONGREGATION_BIBLE_STUDY)) {
      return AssignmentType.CONGREGATION_BIBLE_STUDY;
    }
    if (includesMeetingPartTitle(title, MEETING_PARTS.LOCAL_NEEDS)) {
      return AssignmentType.LOCAL_NEEDS;
    }
    if (includesMeetingPartTitle(title, MEETING_PARTS.SPEECH)) {
      return AssignmentType.SPEECH;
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

  changeWeeklyProgram(item: WeeklyProgramPdF, type: string) {
    if (this.readOnly) return;
    const target = this.getWeeklyPublisherTarget(type);
    const isRestrictedExplainingBeliefsSpeech = isExplainingBeliefsSpeechAssignment(item.assignment);

    if (target) {
      const assistantRestriction = assignmentAssistantRestriction(item.assignment);
      if (target.field === "assistant" && (assistantRestriction || isRestrictedExplainingBeliefsSpeech || isSpeechAssignment(item.assignment))) {
        this.showNoAssistantRestriction(assistantRestriction ?? undefined);
        return;
      }

      this.resolveAssignmentType(item, type);
      this.getWeeklyProgramForRoom(item, target.room).subscribe({
        next: (weeklyProgram) => {
          if (!weeklyProgram) {
            console.error("No se encontró el programa semanal para la sala", target.room);
            return;
          }
          if (target.field === "assistant" && this.isTeachersSection(item.assignment.sectionMeeting) && !weeklyProgram.responsible) {
            void Swal.fire("Seleccione primero al responsable.");
            return;
          }

          // Las respuestas resumidas pueden omitir assignment.meeting.
          // La semana del programa conserva la fecha necesaria para consultar candidatos.
          const week = this.findProgramForItem(item)?.meeting?.week ?? weeklyProgram.assignment?.meeting?.week ?? null;
          if (this.shouldUseAssistantAssignmentModal(item, target, weeklyProgram)) {
            this.openAssistantAssignmentModal(item, target, weeklyProgram, week);
            return;
          }
          this.modalService
            .assignPublisherWeeklyProgram(
              weeklyProgram,
              this.assignmentType,
              target.modalType,
              target.room,
              isRestrictedExplainingBeliefsSpeech,
              week,
            )
            .then((data: unknown) => this.handlePublisherSelection(item, target, weeklyProgram, data))
            .catch((error) => console.error("No se pudo abrir el selector de publicadores", error));
        },
        error: (error) => console.error("No se pudo preparar la asignación para la sala", target.room, error),
      });
      return;
    }

    switch (type) {
      case WeeklyProgramChangeType.START_TIME:
        this.modalService
          .selectedHour(item.startTime)
          .then((data) => {
            if (data === ModalResult.CLOSE) {
              return;
            }
            const program = this.findProgramForItem(item);
            const rows = program?.weeklyPrograms.filter((row) => this.matchesAssignment(row.assignment, item.assignment)) ?? [];
            if (!rows.length) {
              void Swal.fire("No se pudo actualizar la hora", "No se encontró la asignación semanal. Actualiza el programa e inténtalo de nuevo.", "error");
              return;
            }
            forkJoin(rows.map((row) => this.updateWeeklyProgram({ ...row, startTime: data }))).subscribe({
              next: (savedRows) => {
                savedRows.forEach((saved, index) => Object.assign(rows[index], saved));
                item.startTime = savedRows.find((saved) => saved.id === item.id)?.startTime ?? savedRows[0].startTime;
                this.updateWeeksForPrint();
              },
              error: (error) => {
                void Swal.fire({
                  title: "No se pudo actualizar la hora",
                  text: error?.error?.message || "No se pudo guardar el cambio. Inténtalo de nuevo.",
                  icon: "error",
                  confirmButtonText: "Entendido",
                });
              },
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
            if (data === ModalResult.CLOSE) {
              return;
            }
            item = data;
            this.saveWeeklyProgram(item).subscribe((data) => {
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

  private showNoAssistantRestriction(message = "La fuente identifica esta parte como un discurso. Solo se puede asignar a hermanos y no lleva ayudante en ninguna sala."): void {
    this.modalService
      .info(
        "Asignación sin ayudante",
        message,
        ModalTitleEnums.INFORMACION,
        ModalTypeEnums.INFO,
      )
      .catch((): void => undefined);
  }

  private shouldUseAssistantAssignmentModal(
    item: WeeklyProgramPdF,
    target: WeeklyPublisherTarget,
    weeklyProgram: WeeklyProgram,
  ): boolean {
    return target.field === "assistant" &&
      this.isTeachersSection(item.assignment.sectionMeeting) &&
      !assignmentAssistantRestriction(item.assignment) &&
      weeklyProgram.responsible?.id != null;
  }

  private openAssistantAssignmentModal(
    item: WeeklyProgramPdF,
    target: WeeklyPublisherTarget,
    weeklyProgram: WeeklyProgram,
    week: string | number | null,
  ): void {
    const targetDate = week == null ? "" : toWeekDate(week);
    if (!targetDate && weeklyProgram.assignment.id == null) {
      void Swal.fire("No se pudo abrir el selector", "No se pudo identificar la fecha de esta asignación.", "error");
      return;
    }

    const request: AssistantAssignmentRequest = {
      congregationId: weeklyProgram.congregation.id,
      responsibleUserId: weeklyProgram.responsible!.id,
      ...(weeklyProgram.assignment.id != null ? { assignmentId: weeklyProgram.assignment.id } : {}),
      ...(targetDate ? { targetDate } : {}),
      room: target.room,
      excludeUserIds: this.unpersistedAssignedUserIds(weeklyProgram, weeklyProgram.responsible!.id),
    };
    this.modalService.assignAssistantWeeklyProgram(request)
      .then((publisher: Publisher) => this.handlePublisherSelection(item, target, weeklyProgram, publisher))
      .catch((): void => undefined);
  }

  private unpersistedAssignedUserIds(origin: WeeklyProgram, responsibleId: number): number[] {
    const program = this.findProgramForItem(origin);
    if (!program) return [];

    const ids = program.weeklyPrograms
      .filter((row) => row !== origin && row.id == null)
      .flatMap((row) => [row.responsible?.id, row.assistant?.id])
      .filter((id): id is number => id != null && id !== responsibleId);
    return [...new Set(ids)];
  }

  private isTeachersSection(value?: string | null): boolean {
    return (value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toUpperCase() === "SEAMOS MEJORES MAESTROS";
  }

  private resolveAssignmentType(item: WeeklyProgram, type: string): string {
    if (
      item.assignment.sectionMeeting.includes(SectionMeeting.NUESTRA_VIDA_CRISTIANA) &&
      !isCongregationBibleStudyAssignment(item.assignment) &&
      !includesMeetingPartTitle(item.assignment.title, MEETING_PARTS.LOCAL_NEEDS)
    ) {
      this.assignmentType = AssignmentType.OTHER_PART_LIVING_AS_CHRISTIANS;
    } else {
      this.selectAssignmentType(item, type);
    }

    return this.assignmentType;
  }

  private getWeeklyPublisherTarget(type: string): WeeklyPublisherTarget | null {
    switch (type) {
      case WeeklyProgramChangeType.RESPONSIBLE:
        return {
          room: MeetingRoom.MAIN,
          field: "responsible",
          viewField: "responsible",
          modalType: WeeklyProgramChangeType.RESPONSIBLE,
        };
      case WeeklyProgramChangeType.ASSISTANT:
        return {
          room: MeetingRoom.MAIN,
          field: "assistant",
          viewField: "assistant",
          modalType: WeeklyProgramChangeType.ASSISTANT,
        };
      case WeeklyProgramChangeType.RESPONSIBLE_B:
        return {
          room: MeetingRoom.AUXILIARY,
          field: "responsible",
          viewField: "responsibleB",
          modalType: WeeklyProgramChangeType.RESPONSIBLE,
        };
      case WeeklyProgramChangeType.ASSISTANT_B:
        return {
          room: MeetingRoom.AUXILIARY,
          field: "assistant",
          viewField: "assistantB",
          modalType: WeeklyProgramChangeType.ASSISTANT,
        };
      default:
        return null;
    }
  }

  private getWeeklyProgramForRoom(item: WeeklyProgramPdF, room: MeetingRoom): Observable<WeeklyProgram | null> {
    const program = this.findProgramForItem(item);
    const existing = this.filterRoom(item, room);
    if (existing) {
      existing.program ??= program?.id;
      return of(existing);
    }

    if (!program) {
      return of(null);
    }

    const weeklyProgram: WeeklyProgram = {
      assignment: item.assignment,
      congregation: item.congregation,
      program: program.id,
      startTime: item.startTime,
      room,
      responsible: null,
      assistant: null,
    };

    return of(weeklyProgram);
  }

  private handlePublisherSelection(
    item: WeeklyProgramPdF,
    target: WeeklyPublisherTarget,
    weeklyProgram: WeeklyProgram,
    data: unknown,
  ): void {
    if (data === ModalResult.CLOSE) {
      return;
    }

    if (data) {
      this.persistPublisherAssignment(item, target, weeklyProgram, data as Publisher);
      return;
    }

    if (data == null) {
      if (weeklyProgram.id == null) return;
      const role = target.field === "responsible" ? "responsable" : "ayudante";
      const roomSuffix = target.room === MeetingRoom.AUXILIARY ? " B" : "";

      Swal.fire({
        title: "¿Estás seguro?",
        text: `Esta a punto de borrar el ${role}${roomSuffix} de la asignación`,
        icon: "warning",
        showCancelButton: true,
        confirmButtonColor: "#3085d6",
        cancelButtonColor: "#d33",
        confirmButtonText: "Sí, bórralo!",
      }).then((result) => {
        if (result.isConfirmed) {
          this.persistPublisherAssignment(item, target, weeklyProgram, null);
        }
      });
    }
  }

  private persistPublisherAssignment(
    item: WeeklyProgramPdF,
    target: WeeklyPublisherTarget,
    weeklyProgram: WeeklyProgram,
    publisher: Publisher | null,
  ): void {
    const request = { ...weeklyProgram, [target.field]: publisher } as WeeklyProgram;

    this.updateWeeklyProgram(request).subscribe({
      next: (saved) => {
        this.storeWeeklyProgram(saved);
        Object.assign(weeklyProgram, saved);
        this.setPdfPublisher(item, target.viewField, publisher);

        if (publisher && target.field === "assistant" && this.assignmentType === AssignmentType.CONGREGATION_BIBLE_STUDY_READER) {
          this.modalService.info(
            "Recordatorio",
            "Los hermanos deben ser lectores aprobados por el cuerpo de Ancianos (sfl 1:2.8). Si ya fue aprobado vaya al modulo PRIVILEGIOS.",
            ModalTitleEnums.INFORMACION,
            ModalTypeEnums.INFO,
          );
        }
      },
      error: (error) => console.error("No se pudo guardar la asignación", error),
    });
  }

  private setPdfPublisher(item: WeeklyProgramPdF, field: PdfPublisherField, publisher: Publisher | null): void {
    item[field] = publisher;
  }

  private storeWeeklyProgram(saved: WeeklyProgram): void {
    const program = this.findProgramForItem(saved);
    if (!program) return;
    const stored = program.weeklyPrograms.find((row) => row.id === saved.id);
    if (stored) Object.assign(stored, saved);
    else program.weeklyPrograms = [...program.weeklyPrograms, saved];
  }

  private findProgramForItem(item: WeeklyProgram): Program | undefined {
    return (
      this.semanas?.find((week) => week.id != null && week.id === item.program) ??
      this.semanas?.find((week) => item.id != null && week.weeklyPrograms.some((weeklyProgram) => weeklyProgram.id === item.id))
    );
  }

  private matchesWeeklyProgram(candidate: WeeklyProgram, item: WeeklyProgram, room: MeetingRoom): boolean {
    return candidate.room?.toUpperCase() === room && this.matchesAssignment(candidate.assignment, item.assignment);
  }

  private matchesAssignment(left: WeeklyProgram["assignment"], right: WeeklyProgram["assignment"]): boolean {
    if (left?.id != null && right?.id != null) {
      if (left.id === right.id) {
        return true;
      }
    }

    return (
      left?.sectionMeeting === right?.sectionMeeting &&
      left?.number === right?.number &&
      normalizeProgramTitle(left?.title) === normalizeProgramTitle(right?.title)
    );
  }
  addAssign(item: Program, sectionMeeting: string) {
    if (this.readOnly) return;
    this.modalService.AddAssignment(item, sectionMeeting);
  }

  print(week: Program, orientation: "normal" | "landscape") {
    // `week` proviene de la vista PDF, que fusiona las salas A y B. Para
    // imprimir una sola semana sin perder la sala auxiliar, se envía el
    // programa original, igual que en la opción Imprimir del menú.
    const program = this.semanas.find((candidate) => candidate.id === week.id) ?? week;
    this.dataService.setMeeting([program]);
    this.modalService.printer(orientation);
  }
  printAssig(week: ProgramPdf) {
    // La vista recibe un ProgramPdf para mostrar juntas las salas A y B, pero
    // sus filas se fusionan y la sala principal queda como base. La hoja S-89
    // necesita el programa original para conservar cada asignación de todas
    // las salas de esta semana.
    const program = this.semanas.find((candidate) => candidate.id === week.id) ?? week;
    this.dataService.setMeeting([program]);
    this.modalService.printerAssig();
  }
  filterRoom(item: WeeklyProgram, room = MeetingRoom.AUXILIARY): WeeklyProgram | undefined {
    const program = this.findProgramForItem(item);

    return program?.weeklyPrograms.find(
      (weeklyProgram) => weeklyProgram.room?.toUpperCase() === room && this.matchesAssignment(weeklyProgram.assignment, item.assignment),
    );
  }

  filterProgram(item: Program, room = MeetingRoom.AUXILIARY) {
    return this.semanas.find((p) => p.id == item.id);
  }
  consultar(filtros: { fechaDesde: any; fechaHasta: any }) {
    this.filtrar.emit(filtros);
  }

  private filtersModalRef?: NgbModalRef;

  public openFiltersModal(content: TemplateRef<unknown>): void {
    this.filtersModalRef = this.ngbModal.open(content, {
      backdrop: "static",
      centered: true,
      animation: true,
      fullscreen: "sm",
      windowClass: "program-filter-modal-window",
    });
  }

  public closeFiltersModal(): void {
    this.filtersModalRef?.dismiss();
    this.filtersModalRef = undefined;
  }

  public onFiltersSelected(filtros: { fechaDesde: any; fechaHasta: any }): void {
    this.consultar(filtros);
    this.filtersModalRef?.close();
    this.filtersModalRef = undefined;
  }
}

function toWeekDate(value: string | number): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : "";
}
