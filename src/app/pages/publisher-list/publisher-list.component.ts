import { Component, DestroyRef, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { EMPTY, Subject, catchError, of, switchMap } from "rxjs";
import { Congregation, Publisher } from "src/app/core/interfaces/reuniones.interface";
import { CongregationsService } from "src/app/core/services/congregations/congregations.service";
import { NotificationService } from "src/app/core/services/nofitications/notification.service";
import { DataService } from "src/app/core/services/data/data.service";
import { LoaderService } from "src/app/core/services/loader/loader.service";
import { UsersService } from "src/app/core/services/users/users.service";
import Swal from "sweetalert2";
import { MatDialog } from "@angular/material/dialog";
import type {
  UsersCreateOrUpdateComponent as UsersCreateOrUpdateComponentType,
  UsersCreateOrUpdateDialogData,
} from "src/app/shared/components/users-create-or-update/users-create-or-update.component";

@Component({
  selector: "vmc-publisher-list",
  templateUrl: "./publisher-list.component.html",
  styleUrls: ["./publisher-list.component.scss"],
  standalone: false,
})
export class PublisherListComponent {
  showSpinner = true;
  publisherList: Publisher[] = [];
  searchTerm = "";
  isAdmin = false;
  loadError = false;
  congregations: Congregation[] = [];
  selectedCongregationId: number | null = null;
  private sessionCongregationId: number | null = null;
  private readonly destroyRef = inject(DestroyRef);
  private readonly congregationService = inject(CongregationsService);
  private readonly notify = inject(NotificationService);
  private readonly loadCongregation = new Subject<number | null>();
  userService = inject(UsersService);
  constructor(
    private dataService: DataService,
    private loaderService: LoaderService,
    private dialog: MatDialog,
  ) {
    this.subscrp();
  }
  subscrp() {
    this.loadCongregation.pipe(
      switchMap(id => id === null ? EMPTY : this.userService.getUsersByCongregation(id).pipe(
        catchError(() => {
          this.loadError = true;
          this.notify.error("No se pudieron cargar los publicadores de la congregación.", "Error");
          return of([] as Publisher[]);
        }),
      )),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(data => { this.publisherList = data; this.showSpinner = false; });
    this.dataService.getPubliherList$().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((data) => {
      if (!this.isAdmin && data) {
        this.publisherList = data;
      }
    });
    this.loaderService.getLoaderSearchPublisher$().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((data) => {
      if (!this.isAdmin) this.showSpinner = data;
    });
    this.dataService.getCongregation$().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(congregation => {
      this.sessionCongregationId = congregation?.id || null;
      if (this.isAdmin && !this.selectedCongregationId && this.sessionCongregationId) {
        this.selectCongregation(this.sessionCongregationId);
      }
    });
    this.dataService.getIsAdmin().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(isAdmin => {
      if (this.isAdmin === isAdmin) return;
      this.isAdmin = isAdmin;
      if (isAdmin) {
        this.congregationService.getAllCongregations().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
          next: congregations => this.congregations = congregations,
          error: () => this.notify.error("No se pudieron cargar las congregaciones.", "Error"),
        });
        if (this.sessionCongregationId) this.selectCongregation(this.sessionCongregationId);
        else this.showSpinner = false;
      } else {
        this.loadCongregation.next(null);
        this.loadError = false;
        this.selectedCongregationId = null;
        this.dataService.getPublishersFromDB();
      }
    });
  }

  selectCongregation(id: number): void {
    if (!this.isAdmin || !id) return;
    this.selectedCongregationId = id;
    this.loadError = false;
    this.publisherList = [];
    this.showSpinner = true;
    this.loadCongregation.next(id);
  }
  get filteredPublisherList(): Publisher[] {
    const normalizedSearch = this.normalizeText(this.searchTerm);

    if (!normalizedSearch) {
      return this.publisherList;
    }

    return this.publisherList.filter((publisher) => this.normalizeText(publisher.fullName).includes(normalizedSearch));
  }

  private normalizeText(value?: string | null): string {
    return (value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase()
      .trim();
  }

  async edit(publisherSelected: Publisher) {
    const { UsersCreateOrUpdateComponent } = await import(
      "src/app/shared/components/users-create-or-update/users-create-or-update.component"
    );

    this.dialog
      .open<UsersCreateOrUpdateComponentType, UsersCreateOrUpdateDialogData, Publisher>(UsersCreateOrUpdateComponent, {
        data: { publisherId: publisherSelected.id },
        width: "min(1200px, 96vw)",
        maxWidth: "96vw",
        maxHeight: "92vh",
        autoFocus: false,
      })
      .afterClosed()
      .subscribe((savedPublisher) => {
        if (!savedPublisher?.id) {
          return;
        }

        if (this.isAdmin && this.selectedCongregationId) this.selectCongregation(this.selectedCongregationId);
        else this.publisherList = this.publisherList.map((publisher) => (publisher.id === savedPublisher.id ? savedPublisher : publisher));
      });
  }

  delete(publisherSelected: Publisher) {
    Swal.fire({
      title: "¿Estás seguro?",
      text: `Esta a punto de Borrar a ${publisherSelected.fullName}`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#3085d6",
      cancelButtonColor: "#d33",
      confirmButtonText: "Sí, bórralo!",
    }).then((result) => {
      if (result.isConfirmed) {
        this.userService.delete(publisherSelected).subscribe({
          next: () => {
          this.dataService.getPublishersFromDB();
          if (this.isAdmin && this.selectedCongregationId) this.selectCongregation(this.selectedCongregationId);
          Swal.fire({
            title: "Borrado",
            text: "Registro borrado correctamente.",
            icon: "success",
          });
          },
          error: (error) => Swal.fire({
            title: "No se pudo borrar",
            text: typeof error?.error === "string" ? error.error : (error?.error?.message ?? "Intenta de nuevo."),
            icon: "error",
          }),
        });
      }
    });
  }
}

export interface PeriodicElement {
  name: string;
  position: number;
  weight: number;
  symbol: string;
}
