import { CommonModule } from "@angular/common";
import { Component, EventEmitter, Input, OnInit, Output } from "@angular/core";
import { HttpErrorResponse } from "@angular/common/http";
import { MatTabsModule } from "@angular/material/tabs";
import { AssistantAssignmentCandidate, AssistantAssignmentRequest, AssistantAssignmentResponse } from "src/app/core/interfaces/assignment-balancing.interface";
import { Publisher } from "src/app/core/interfaces/reuniones.interface";
import { UsersService } from "src/app/core/services/users/users.service";

@Component({
  selector: "vmc-assistant-assignment-modal",
  standalone: true,
  imports: [CommonModule, MatTabsModule],
  templateUrl: "./assistant-assignment-modal.component.html",
  styleUrls: ["./assistant-assignment-modal.component.scss"],
})
export class AssistantAssignmentModalComponent implements OnInit {
  @Input({ required: true }) data!: AssistantAssignmentRequest;
  @Output() readonly onClose = new EventEmitter<void>();
  @Output() readonly onClicked = new EventEmitter<Publisher>();

  response: AssistantAssignmentResponse | null = null;
  loading = true;
  error = "";

  constructor(private readonly usersService: UsersService) {}

  ngOnInit(): void {
    this.loadCandidates();
  }

  select(candidate: AssistantAssignmentCandidate): void {
    // The weekly-program persistence flow owns saving; this modal only chooses.
    this.onClicked.emit(candidate.candidate.user as Publisher);
  }

  trackCandidate(_: number, item: AssistantAssignmentCandidate): number {
    return item.candidate.user.id;
  }

  recencyLabel(candidate: AssistantAssignmentCandidate): string {
    if (!candidate.lastAssignmentTogetherDate) return "Sin asignaciones previas";
    if (candidate.daysSinceLastAssignmentTogether != null && candidate.daysSinceLastAssignmentTogether < 7) {
      return `Hace ${candidate.daysSinceLastAssignmentTogether} ${candidate.daysSinceLastAssignmentTogether === 1 ? "día" : "días"}`;
    }
    if (candidate.weeksSinceLastAssignmentTogether != null) {
      return `Hace ${candidate.weeksSinceLastAssignmentTogether} ${candidate.weeksSinceLastAssignmentTogether === 1 ? "semana" : "semanas"}`;
    }
    return "Sin información de antigüedad";
  }

  globalAssignmentLabel(candidate: AssistantAssignmentCandidate): string {
    if (!candidate.lastGlobalAssignmentDate) return "Sin asignaciones previas";
    if (candidate.daysSinceLastGlobalAssignment == null) return "Sin información de antigüedad";
    const days = candidate.daysSinceLastGlobalAssignment;
    return `Hace ${days} ${days === 1 ? "día" : "días"}`;
  }

  private loadCandidates(): void {
    this.loading = true;
    this.error = "";
    this.usersService.getAssistantAssignmentCandidates(this.data).subscribe({
      next: (response) => {
        this.response = response;
        this.loading = false;
      },
      error: (error: HttpErrorResponse) => {
        this.error = typeof error.error?.message === "string" && error.error.message.trim()
          ? error.error.message.trim()
          : "No se pudieron cargar los ayudantes disponibles.";
        this.loading = false;
      },
    });
  }
}
