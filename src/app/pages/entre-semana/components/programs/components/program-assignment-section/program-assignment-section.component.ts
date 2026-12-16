import { CommonModule } from "@angular/common";
import { Component, EventEmitter, Input, OnDestroy, OnInit, Output, TemplateRef, ViewChild, inject } from "@angular/core";
import { NgbModal, NgbTooltipModule } from "@ng-bootstrap/ng-bootstrap";
import { ProgramPdf, WeeklyProgramPdF } from "src/app/core/interfaces/print-pdf.interface";
import { Assignment, Publisher } from "src/app/core/interfaces/reuniones.interface";
import { ProgramValidationsService } from "src/app/core/services/program/program-validations.service";
import { SharedModule } from "src/app/shared/shared.module";
import { Utils } from "src/app/shared/Utils";
import { getPublisherAlertStyle, getPublisherAlertText } from "../publisher-warning.util";
import { MeetingRoom, WeeklyProgramChangeType } from "src/app/core/constants/program.constants";
import { needsOverseerTalkTitle, isSpecialEventWeek } from "src/app/core/utils/program-event.util";
import { SectionMeeting } from "src/app/core/enums/meetings.enums";
import { AssignmentSourceComponent } from "src/app/shared/components/assignment-source/assignment-source.component";
import { StopwatchService } from "src/app/core/services/stopwatch/stopwatch.service";
import { StopwatchModalComponent } from "src/app/shared/components/stopwatch-modal/stopwatch-modal.component";
import { isCongregationBibleStudyAssignment, isSpeechAssignment } from "../../program-assignment.util";
import { isExplainingBeliefsSpeechAssignment } from "src/app/core/utils/assignment-eligibility.util";

@Component({
  selector: "vmc-program-assignment-section",
  templateUrl: "./program-assignment-section.component.html",
  styleUrls: ["./program-assignment-section.component.scss"],
  imports: [CommonModule, SharedModule, NgbTooltipModule, AssignmentSourceComponent, StopwatchModalComponent],
})
export class ProgramAssignmentSectionComponent implements OnInit, OnDestroy {
  private readonly programValidations = inject(ProgramValidationsService);
  @Input() public week!: ProgramPdf;
  @Input() public sectionMeeting = "";
  @Input() public title = "";
  @Input() public legendClass = "";
  @Input() public room = MeetingRoom.MAIN;
  @Input() public readOnly = false;
  @Input() public singleRoom = false;
  @Input() public hasAuxiliaryRoom = false;
  @Input() public collapseSourcesByDefault = false;
  @Input() public isAdmin = false;
  @Input() public porAsignar = "por asignar";
  @Input() public renderFieldset = true;

  @Output() public addAssignment = new EventEmitter<{ program: ProgramPdf; sectionMeeting: string }>();
  @Output() public weeklyProgramChange = new EventEmitter<{ item: WeeklyProgramPdF; type: string }>();

  public readonly weeklyProgramChangeType = WeeklyProgramChangeType;
  public readonly treasuresSection = SectionMeeting.TESOROS_DE_LA_BIBLIA;
  public readonly teachersSection = SectionMeeting.SEAMOS_MEJORES_MAESTROS;
  public readonly livingSection = SectionMeeting.NUESTRA_VIDA_CRISTIANA;
  public readonly publisherTooltipPlacement = "top";

  public sectionCollapsed = false;
  private collapsedAssignmentKeys = new Set<string>();

  public activeStopwatchId: number | null = null;
  public activeStopwatchTitle = "";
  public activeSourceAssignment: Assignment | null = null;
  @ViewChild("sourceModal") private sourceModal?: TemplateRef<unknown>;
  private clickTimers = new Map<number, ReturnType<typeof setTimeout>>();

  constructor(public stopwatchService: StopwatchService, private modal: NgbModal) {}

  public openSource(assignment: Assignment): void {
    if (!this.sourceModal) return;
    this.activeSourceAssignment = assignment;
    this.modal.open(this.sourceModal, { centered: true, size: "lg", ariaLabelledBy: "assignment-source-title" });
  }

  public get sourcePlainText(): string {
    const source = this.activeSourceAssignment?.sourceHtml?.trim();
    if (!source) return this.activeSourceAssignment?.sourceText?.trim() ?? "";
    if (typeof DOMParser === "undefined") return this.activeSourceAssignment?.sourceText?.trim() ?? "";

    const document = new DOMParser().parseFromString(source, "text/html");
    document.body.querySelectorAll("br, p, div, li, h1, h2, h3, h4, h5, h6").forEach((element) => {
      element.after(document.createTextNode(" "));
    });
    return (document.body.textContent ?? "").replace(/\s+/g, " ").trim();
  }

  public ngOnInit(): void {
    if (this.collapseSourcesByDefault) {
      for (const item of this.sectionItems) {
        this.collapsedAssignmentKeys.add(this.getAssignmentCollapseKey(item));
      }
    }
  }

  public ngOnDestroy(): void {
    this.clickTimers.forEach((t) => clearTimeout(t));
  }

  public getItemId(item: WeeklyProgramPdF): number {
    return item.id ?? item.assignment?.id ?? 0;
  }

  public openStopwatch(item: WeeklyProgramPdF): void {
    this.activeStopwatchId = this.getItemId(item);
    this.activeStopwatchTitle = item.assignment?.title ?? "";
  }

  public closeStopwatch(): void {
    this.activeStopwatchId = null;
  }

  /** 1 clic = parar/reanudar · 2 clics = poner a cero y detener */
  public onInlineTimerClick(id: number): void {
    if (this.clickTimers.has(id)) {
      // Segundo clic → poner a cero y dejar detenido.
      clearTimeout(this.clickTimers.get(id));
      this.clickTimers.delete(id);
      this.stopwatchService.reset(id);
      return;
    }
    const state = this.stopwatchService.getState(id);
    if (state.running) {
      this.stopwatchService.stop(id);
    } else {
      this.stopwatchService.start(id);
    }
    const timer = setTimeout(() => this.clickTimers.delete(id), 300);
    this.clickTimers.set(id, timer);
  }

  public removeStopwatch(id: number): void {
    clearTimeout(this.clickTimers.get(id));
    this.clickTimers.delete(id);
    this.stopwatchService.remove(id);
    if (this.activeStopwatchId === id) this.closeStopwatch();
  }

  public formatElapsed(ms: number): string {
    const totalSec = Math.floor(ms / 1000);
    const cs = Math.floor((ms % 1000) / 10);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = (n: number) => n.toString().padStart(2, "0");
    const base = h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
    return `${base}.${pad(cs)}`;
  }

  public get sectionItems(): WeeklyProgramPdF[] {
    const items = this.week?.weeklyPrograms ?? [];

    return items.filter((item) => {
      if (item.assignment.sectionMeeting !== this.sectionMeeting) {
        return false;
      }

      return this.sectionMeeting === this.livingSection || item.room === this.room;
    });
  }

  public adapterTime(dateTime: any): string {
    return Utils.adapterTime(dateTime);
  }

  /** En semanas con evento distinto de asamblea el estudio bíblico debe llevar el título del discurso del superintendente. */
  public needsOverseerTalkTitle(item: WeeklyProgramPdF): boolean {
    return needsOverseerTalkTitle(this.week?.event, item?.assignment?.title);
  }

  public get isSpecialEventWeek(): boolean {
    return isSpecialEventWeek(this.week?.event);
  }

  public onAddAssignment(): void {
    if (this.readOnly) return;
    this.addAssignment.emit({ program: this.week, sectionMeeting: this.sectionMeeting });
  }

  public onWeeklyProgramChange(item: WeeklyProgramPdF, type: string): void {
    if (this.readOnly) return;
    this.weeklyProgramChange.emit({ item, type });
  }

  public toggleSection(): void {
    this.sectionCollapsed = !this.sectionCollapsed;
  }

  public toggleAssignment(item: WeeklyProgramPdF): void {
    const key = this.getAssignmentCollapseKey(item);

    if (this.collapsedAssignmentKeys.has(key)) {
      this.collapsedAssignmentKeys.delete(key);
      return;
    }

    this.collapsedAssignmentKeys.add(key);
  }

  public isAssignmentCollapsed(item: WeeklyProgramPdF): boolean {
    return this.collapsedAssignmentKeys.has(this.getAssignmentCollapseKey(item));
  }

  public getPublisherAlertText(publisher?: Publisher | null): string {
    return getPublisherAlertText(this.programValidations.validationsFor(this.week.id, publisher?.id));
  }

  public getPublisherAlertStyle(publisher?: Publisher | null): Record<string, string> {
    return getPublisherAlertStyle(publisher, this.programValidations.validationsFor(this.week.id, publisher?.id));
  }

  public isSpeech(item: WeeklyProgramPdF): boolean {
    return isSpeechAssignment(item.assignment);
  }

  public isCongregationBibleStudy(item: WeeklyProgramPdF): boolean {
    return isCongregationBibleStudyAssignment(item.assignment);
  }

  public isExplainingBeliefsSpeech(item: WeeklyProgramPdF): boolean {
    return isExplainingBeliefsSpeechAssignment(item.assignment);
  }

  private getAssignmentCollapseKey(item: WeeklyProgramPdF): string {
    return `${this.sectionMeeting}:${item.id ?? item.assignment?.id ?? item.assignment?.number ?? "unknown"}`;
  }
}
