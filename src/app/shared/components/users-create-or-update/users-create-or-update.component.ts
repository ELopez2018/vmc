import { CommonModule } from "@angular/common";
import { Component, Inject, OnInit, Optional } from "@angular/core";
import { AbstractControl, FormBuilder, FormControl, FormGroup, FormsModule, ReactiveFormsModule, ValidationErrors, Validators } from "@angular/forms";
import { DateAdapter, MAT_DATE_LOCALE } from "@angular/material/core";
import { MAT_DIALOG_DATA, MatDialogRef } from "@angular/material/dialog";
import { ActivatedRoute } from "@angular/router";
import { catchError, finalize, forkJoin, map, of, switchMap } from "rxjs";
import { ApiErrorResponse, AssignmentType, AssignmentTypePermission, Congregation, Publisher } from "src/app/core/interfaces/reuniones.interface";
import { AssignmentTypesService } from "src/app/core/services/assignment-types/assignment-types.service";
import { CongregationsService } from "src/app/core/services/congregations/congregations.service";
import { DataService } from "src/app/core/services/data/data.service";
import { NotificationService } from "src/app/core/services/nofitications/notification.service";
import { UserAssignmentTypesService } from "src/app/core/services/user-assignment-types/user-assignment-types.service";
import { UsersService } from "src/app/core/services/users/users.service";
import { SharedModule } from "../../shared.module";

export interface UsersCreateOrUpdateDialogData {
  publisherId?: number;
}

type ConfigurablePermissionProfile = "elder" | "ministerialServant";

interface StoredPermissionProfiles {
  elder: number[];
  ministerialServant: number[];
}

@Component({
  selector: "users-create-or-update",
  templateUrl: "./users-create-or-update.component.html",
  styleUrls: ["./users-create-or-update.component.scss"],
  imports: [SharedModule, FormsModule, ReactiveFormsModule, CommonModule],
})
export class UsersCreateOrUpdateComponent implements OnInit {
  private readonly permissionProfilesStorageKey = "vmc.assignment-permission-profiles";
  private readonly defaultFrequencyDays = 30;
  public congregationSelected!: Congregation;
  public formulario!: FormGroup;
  public allCongregations: Congregation[] = [];
  public assignmentTypes: AssignmentType[] = [];
  public isAdmin = false;
  public isSaving = false;
  public isSavingPassword = false;
  public passwordForm = this.fb.nonNullable.group({ password: "", confirmation: "" });
  public passwordError = "";
  public isLoadingAssignmentTypes = false;
  public assignmentTypesLoadFailed = false;
  public isLoadingPermissions = false;
  public permissionsLoadFailed = false;
  public isDialog = false;
  public configuredPermissionProfiles: StoredPermissionProfiles = {
    elder: [],
    ministerialServant: [],
  };

  private currentPublisher?: Publisher;
  private userId: number | null = null;

  constructor(
    private adapter: DateAdapter<any>,
    @Inject(MAT_DATE_LOCALE) private locale: string,
    private dataService: DataService,
    private fb: FormBuilder,
    private usersService: UsersService,
    private congregationsService: CongregationsService,
    private assignmentTypesService: AssignmentTypesService,
    private userAssignmentTypesService: UserAssignmentTypesService,
    private notify: NotificationService,
    private routes: ActivatedRoute,
    @Optional() @Inject(MAT_DIALOG_DATA) private dialogData: UsersCreateOrUpdateDialogData | null,
    @Optional() private dialogRef: MatDialogRef<UsersCreateOrUpdateComponent, Publisher> | null,
  ) {
    this.locale = "co";
    this.adapter.setLocale(this.locale);
    this.isDialog = Boolean(this.dialogRef);
  }

  ngOnInit(): void {
    this.configuredPermissionProfiles = this.readPermissionProfiles();
    this.makeForm();
    this.loadCurrentCongregation();
    this.loadAdminState();
    this.getAllCong();
    this.loadAssignmentTypes();
    this.loadPublisherForEdit();
  }

  makeFormWithData(publisher: Publisher): void {
    this.currentPublisher = publisher;
    this.userId = publisher.id;

    this.formulario = this.fb.group({
      id: new FormControl(publisher.id),
      fullName: new FormControl(publisher.fullName),
      image: new FormControl(publisher.image),
      firstName: new FormControl(publisher.firstName, [Validators.required, Validators.maxLength(80)]),
      secondName: new FormControl(publisher.secondName, [Validators.maxLength(80)]),
      lastName: new FormControl(publisher.lastName, [Validators.maxLength(80)]),
      surname: new FormControl(publisher.surname, [Validators.maxLength(80)]),
      birthdate: new FormControl(publisher.birthdate),
      frequency: new FormControl(publisher.frequency, [this.integerValidator]),
      gender: new FormControl(publisher.gender, [Validators.required]),
      documentNumber: new FormControl(publisher.documentNumber, [this.documentNumberValidator]),
      documentType: new FormControl(publisher.documentType, [Validators.required]),
      cellPhone: new FormControl(publisher.cellPhone, [Validators.maxLength(30)]),
      phone: new FormControl(publisher.phone, [Validators.maxLength(30)]),
      email: new FormControl(publisher.email, [Validators.email, Validators.maxLength(120)]),
      congregation: new FormControl(publisher.congregation ?? this.congregationSelected ?? null),
      congregationId: new FormControl(this.resolveCongregationId(publisher), [Validators.required]),
      assignmentTypePermissions: new FormControl(this.buildAssignmentTypePermissions(publisher.assignmentTypePermissions), [this.assignmentTypePermissionsValidator.bind(this)]),
    });
  }

  makeForm(): void {
    this.formulario = this.fb.group({
      id: new FormControl(null),
      fullName: new FormControl(null),
      image: new FormControl(null),
      firstName: new FormControl(null, [Validators.required, Validators.maxLength(80)]),
      secondName: new FormControl(null, [Validators.maxLength(80)]),
      lastName: new FormControl(null, [Validators.maxLength(80)]),
      surname: new FormControl(null, [Validators.maxLength(80)]),
      birthdate: new FormControl(null),
      frequency: new FormControl(this.defaultFrequencyDays, [this.integerValidator]),
      gender: new FormControl("Femenino", [Validators.required]),
      documentNumber: new FormControl(null, [this.documentNumberValidator]),
      documentType: new FormControl("CC", [Validators.required]),
      cellPhone: new FormControl(null, [Validators.maxLength(30)]),
      phone: new FormControl(null, [Validators.maxLength(30)]),
      email: new FormControl(null, [Validators.email, Validators.maxLength(120)]),
      congregation: new FormControl(this.congregationSelected ?? null),
      congregationId: new FormControl(this.congregationSelected?.id ?? null, [Validators.required]),
      assignmentTypePermissions: new FormControl(this.buildAssignmentTypePermissions(), [this.assignmentTypePermissionsValidator.bind(this)]),
    });
  }

  get permissions(): AssignmentTypePermission[] {
    return this.formulario?.get("assignmentTypePermissions")?.value ?? [];
  }

  get disabledSave(): boolean {
    return this.isSaving || this.isLoadingAssignmentTypes || this.isLoadingPermissions || this.permissionsLoadFailed;
  }

  getAllCong(): void {
    this.congregationsService.getAllCongregations().subscribe({
      next: (data) => (this.allCongregations = data),
      error: (error) => this.notify.error(this.getErrorMessage(error, "No se pudieron cargar las congregaciones."), "Error"),
    });
  }

  save(): void {
    if (this.isLoadingAssignmentTypes || this.isLoadingPermissions) {
      this.notify.warning("Espera a que terminen de cargar los permisos.", "Cargando");
      return;
    }

    if (this.assignmentTypesLoadFailed || this.permissionsLoadFailed) {
      this.notify.error("No se pueden guardar permisos sin cargar los tipos de asignación.", "Error");
      return;
    }

    if (this.formulario.invalid) {
      this.formulario.markAllAsTouched();
      this.notify.warning(this.getFormValidationMessage(), "Revisa el formulario", 12000);
      return;
    }

    const publisher = this.usersService.convertUserToSaveRequest(this.buildPublisherPayload());
    this.isSaving = true;

    this.usersService
      .save(publisher)
      .pipe(
        switchMap((savedPublisher: Publisher) => {
          const userId = savedPublisher.id ?? publisher.id;

          if (!userId || this.assignmentTypes.length === 0) {
            return of({ savedPublisher, permissionsSaved: true });
          }

          return this.userAssignmentTypesService
            .updateBulk({
              userId,
              assignments: this.getAssignmentTypePermissionsForBulk(userId).map((permission) => ({
                assignmentTypeId: permission.assignmentTypeId,
                enabled: permission.enabled,
              })),
            })
            .pipe(
              map((assignmentTypePermissions) => ({ savedPublisher: { ...savedPublisher, assignmentTypePermissions }, permissionsSaved: true })),
              catchError((error) => of({ savedPublisher, permissionsSaved: false, error })),
            );
        }),
        finalize(() => (this.isSaving = false)),
      )
      .subscribe({
        next: (result) => {
          const savedPublisher = result.savedPublisher;
          if (!result.permissionsSaved) {
            this.notify.error(`La ficha se guardó, pero los permisos no: ${this.getErrorMessage("error" in result ? result.error : null, "Error de permisos")}`, "Guardado parcial", 12000);
          } else {
            this.notify.success("El publicador fue almacenado correctamente.", "Listo");
          }
          this.currentPublisher = savedPublisher;
          this.userId = savedPublisher.id ?? this.userId;
          this.dataService.getPublishersFromDB();

          const signedInUser = this.dataService.getCurrentPublisherSnapshot();
          if (signedInUser?.id === this.userId && signedInUser.email !== publisher.email) {
            this.notify.warning("Tu correo de acceso cambió. Inicia sesión de nuevo.", "Sesión actualizada");
            this.dataService.logout();
            return;
          }

          if (this.isDialog && result.permissionsSaved) {
            this.dialogRef?.close(savedPublisher);
            return;
          }

          this.loadPublisherById(this.userId!);
        },
        error: (error) => this.notify.error(this.getErrorMessage(error, "No se puede guardar."), "No se puede guardar", 12000),
      });
  }

  onChange(): void {
    this.formulario.patchValue({
      congregation: this.congregationSelected,
      congregationId: this.congregationSelected?.id ?? null,
    });
  }

  onCongregationIdChange(congregationId: number): void {
    const congregation = this.allCongregations.find(item => item.id === congregationId);
    this.formulario.patchValue({ congregationId, congregation: congregation ?? null });
  }

  closeDialog(): void {
    this.dialogRef?.close();
  }

  get canSetPassword(): boolean {
    return this.isAdmin && !!this.currentPublisher?.id;
  }

  savePassword(): void {
    if (!this.canSetPassword || this.isSavingPassword) return;
    const { password, confirmation } = this.passwordForm.getRawValue();
    if (!password.trim()) this.passwordError = "La contraseña es obligatoria.";
    else if (password.length > 72 || new TextEncoder().encode(password).length > 72) this.passwordError = "La contraseña no puede superar 72 caracteres ni 72 bytes UTF-8.";
    else if (password !== confirmation) this.passwordError = "Las contraseñas no coinciden.";
    else this.passwordError = "";
    if (this.passwordError) return;

    this.isSavingPassword = true;
    this.usersService.setUserPassword(this.currentPublisher!.id, password)
      .pipe(finalize(() => {
        this.isSavingPassword = false;
        this.passwordForm.reset();
      }))
      .subscribe({
        next: (response) => {
          if (response.status === 204) this.notify.success("La contraseña se guardó correctamente.", "Listo");
          else this.notify.error("No se pudo confirmar que la contraseña se guardó.", "Error");
        },
        error: (error) => {
          const messages: Record<number, string> = {
            400: "La contraseña o los datos enviados no son válidos.",
            401: "La sesión no es válida. Inicia sesión de nuevo.",
            403: "No tienes permiso para cambiar la contraseña.",
            404: "No se encontró el usuario. Actualiza la lista de publicadores.",
          };
          if (error.status === 404) this.dataService.getPublishersFromDB();
          this.notify.error(messages[error.status] ?? "No fue posible guardar la contraseña. Inténtalo más tarde.", "Error");
        },
      });
  }

  isPermissionEnabled(assignmentType: AssignmentType): boolean {
    return Boolean(this.permissions.find((permission) => permission.assignmentTypeId === assignmentType.id)?.enabled);
  }

  onPermissionChange(assignmentType: AssignmentType, enabled: boolean): void {
    const permissions = enabled
      ? this.upsertEnabledAssignmentTypePermission(assignmentType)
      : this.permissions.filter((permission) => permission.assignmentTypeId !== assignmentType.id);

    this.formulario.get("assignmentTypePermissions")?.setValue(permissions);
    this.formulario.get("assignmentTypePermissions")?.markAsDirty();
  }

  setAllPermissions(enabled: boolean): void {
    this.setEnabledAssignmentTypes(enabled ? this.assignmentTypes : []);
  }

  applyBrotherPermissions(): void {
    this.setEnabledAssignmentTypes(
      this.assignmentTypes.filter((assignmentType) => this.isStudentAssignment(assignmentType) || this.isBibleReadingAssignment(assignmentType)),
    );
  }

  applySisterPermissions(): void {
    this.setEnabledAssignmentTypes(
      this.assignmentTypes.filter((assignmentType) => this.isStudentAssignment(assignmentType) && !this.isStudentTalkAssignment(assignmentType)),
    );
  }

  applyConfiguredPermissionProfile(profile: ConfigurablePermissionProfile): void {
    const assignmentTypeIds = this.configuredPermissionProfiles[profile];

    if (assignmentTypeIds.length === 0) {
      this.notify.warning(`Primero configura el perfil ${this.getPermissionProfileLabel(profile)}.`, "Perfil sin configurar");
      return;
    }

    const enabledIds = new Set(assignmentTypeIds);
    this.setEnabledAssignmentTypes(this.assignmentTypes.filter((assignmentType) => enabledIds.has(assignmentType.id)));
  }

  saveConfiguredPermissionProfile(profile: ConfigurablePermissionProfile): void {
    const enabledAssignmentTypeIds = this.assignmentTypes
      .filter((assignmentType) => this.isPermissionEnabled(assignmentType))
      .map((assignmentType) => assignmentType.id);

    if (enabledAssignmentTypeIds.length === 0) {
      this.notify.warning("Activa al menos un permiso antes de guardar el perfil.", "Perfil vacío");
      return;
    }

    this.configuredPermissionProfiles = {
      ...this.configuredPermissionProfiles,
      [profile]: enabledAssignmentTypeIds,
    };
    localStorage.setItem(this.permissionProfilesStorageKey, JSON.stringify(this.configuredPermissionProfiles));
    this.notify.success(`Perfil ${this.getPermissionProfileLabel(profile)} guardado en este dispositivo.`, "Perfil guardado");
  }

  isPermissionProfileConfigured(profile: ConfigurablePermissionProfile): boolean {
    return this.configuredPermissionProfiles[profile].length > 0;
  }

  private loadCurrentCongregation(): void {
    this.dataService.getCongregation$().subscribe((data) => {
      if (!data?.id) {
        return;
      }

      this.congregationSelected = data;
      const currentCongregationId = this.formulario?.get("congregationId")?.value;

      if (this.currentPublisher?.id || currentCongregationId) {
        return;
      }

      this.formulario?.patchValue({
        congregation: data,
        congregationId: data.id,
      });
    });
  }

  private loadAdminState(): void {
    this.dataService.getIsAdmin().subscribe((isAdmin) => {
      this.isAdmin = isAdmin;
    });
  }

  private loadAssignmentTypes(): void {
    this.isLoadingAssignmentTypes = true;
    this.assignmentTypesLoadFailed = false;

    this.assignmentTypesService
      .getAll()
      .pipe(finalize(() => (this.isLoadingAssignmentTypes = false)))
      .subscribe({
        next: (assignmentTypes) => {
          this.assignmentTypes = assignmentTypes;
          this.syncAssignmentTypePermissions();
        },
        error: (error) => {
          this.assignmentTypesLoadFailed = true;
          this.notify.error(this.getErrorMessage(error, "No se pudieron cargar los tipos de asignación."), "Error");
        },
      });
  }

  private loadPublisherForEdit(): void {
    if (this.dialogData?.publisherId) {
      this.userId = this.dialogData.publisherId;
      this.loadPublisherById(this.dialogData.publisherId);
      return;
    }

    const routeUserId = Number(this.routes.snapshot.paramMap.get("id"));

    if (!routeUserId) {
      return;
    }

    this.userId = routeUserId;
    this.loadPublisherById(routeUserId);
  }

  private loadPublisherById(userId: number): void {
    this.isLoadingPermissions = true;
    this.permissionsLoadFailed = false;
    forkJoin({ publisher: this.usersService.getById(userId), permissions: this.userAssignmentTypesService.getByUser(userId) })
      .pipe(finalize(() => (this.isLoadingPermissions = false)))
      .subscribe({
      next: ({ publisher, permissions }) => this.makeFormWithData({ ...publisher, assignmentTypePermissions: permissions }),
      error: (error) => {
        this.permissionsLoadFailed = true;
        this.notify.error(this.getErrorMessage(error, "No se pudo cargar el publicador o sus permisos."), "Error");
      },
    });
  }

  private syncAssignmentTypePermissions(): void {
    if (!this.formulario || this.assignmentTypes.length === 0) {
      return;
    }

    const currentPermissions = this.formulario.get("assignmentTypePermissions")?.dirty
      ? this.permissions : this.currentPublisher?.assignmentTypePermissions;

    const control = this.formulario.get("assignmentTypePermissions");
    control?.setValue(this.buildAssignmentTypePermissions(currentPermissions));
    control?.updateValueAndValidity();
  }

  private buildAssignmentTypePermissions(existingPermissions: AssignmentTypePermission[] = []): AssignmentTypePermission[] {
    const existingByAssignmentTypeId = new Map(existingPermissions.map((permission) => [permission.assignmentTypeId, permission]));

    return this.assignmentTypes.reduce<AssignmentTypePermission[]>((permissions, assignmentType) => {
      const existingPermission = existingByAssignmentTypeId.get(assignmentType.id);

      if (!existingPermission?.enabled) {
        return permissions;
      }

      const userId = existingPermission?.userId ?? this.userId ?? this.currentPublisher?.id ?? null;

      permissions.push({
        userId,
        assignmentTypeId: assignmentType.id,
        assignmentTypeDescription: assignmentType.description,
        assignmentTypeNumber: assignmentType.number,
        enabled: true,
      });

      return permissions;
    }, []);
  }

  private getAssignmentTypePermissions(userId?: number): AssignmentTypePermission[] {
    const resolvedUserId = userId ?? this.userId ?? this.currentPublisher?.id ?? null;

    return this.permissions.map((permission) => ({
      ...permission,
      userId: resolvedUserId,
      enabled: true,
    }));
  }

  private getAssignmentTypePermissionsForBulk(userId?: number): AssignmentTypePermission[] {
    const enabledAssignmentTypeIds = new Set(this.getAssignmentTypePermissions(userId).map((permission) => permission.assignmentTypeId));
    const resolvedUserId = userId ?? this.userId ?? this.currentPublisher?.id ?? null;

    return this.assignmentTypes.map((assignmentType) => ({
      userId: resolvedUserId,
      assignmentTypeId: assignmentType.id,
      assignmentTypeDescription: assignmentType.description,
      assignmentTypeNumber: assignmentType.number,
      enabled: enabledAssignmentTypeIds.has(assignmentType.id),
    }));
  }

  private upsertEnabledAssignmentTypePermission(assignmentType: AssignmentType): AssignmentTypePermission[] {
    const existingPermission = this.permissions.find((permission) => permission.assignmentTypeId === assignmentType.id);
    const enabledPermission: AssignmentTypePermission = {
      userId: existingPermission?.userId ?? this.userId ?? this.currentPublisher?.id ?? null,
      assignmentTypeId: assignmentType.id,
      assignmentTypeDescription: assignmentType.description,
      assignmentTypeNumber: assignmentType.number,
      enabled: true,
    };

    if (existingPermission) {
      return this.permissions.map((permission) => (permission.assignmentTypeId === assignmentType.id ? enabledPermission : permission));
    }

    return [...this.permissions, enabledPermission].sort((a, b) => (a.assignmentTypeNumber ?? 0) - (b.assignmentTypeNumber ?? 0));
  }

  private setEnabledAssignmentTypes(assignmentTypes: AssignmentType[]): void {
    const permissions = assignmentTypes.map((assignmentType) => this.toEnabledPermission(assignmentType));
    const control = this.formulario.get("assignmentTypePermissions");
    control?.setValue(permissions);
    control?.markAsDirty();
    control?.updateValueAndValidity();
  }

  private toEnabledPermission(assignmentType: AssignmentType): AssignmentTypePermission {
    return {
      userId: this.userId ?? this.currentPublisher?.id ?? null,
      assignmentTypeId: assignmentType.id,
      assignmentTypeDescription: assignmentType.description,
      assignmentTypeNumber: assignmentType.number,
      enabled: true,
    };
  }

  private isStudentAssignment(assignmentType: AssignmentType): boolean {
    const type = this.normalizeCatalogValue(assignmentType.type);
    return type === "estudiante" || type === "ayudante";
  }

  private isBibleReadingAssignment(assignmentType: AssignmentType): boolean {
    return (
      assignmentType.number === 3 &&
      this.normalizeCatalogValue(assignmentType.type) === "encargado" &&
      this.normalizeCatalogValue(assignmentType.sectionMeetingTitle) === "tesoros de la biblia"
    );
  }

  private isStudentTalkAssignment(assignmentType: AssignmentType): boolean {
    return (
      this.normalizeCatalogValue(assignmentType.description) === "discurso" &&
      this.normalizeCatalogValue(assignmentType.type) === "estudiante" &&
      this.normalizeCatalogValue(assignmentType.sectionMeetingTitle) === "seamos mejores maestros"
    );
  }

  private normalizeCatalogValue(value: string | null | undefined): string {
    return (value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
  }

  private getPermissionProfileLabel(profile: ConfigurablePermissionProfile): string {
    return profile === "elder" ? "Anciano" : "Siervo ministerial";
  }

  private readPermissionProfiles(): StoredPermissionProfiles {
    const emptyProfiles: StoredPermissionProfiles = { elder: [], ministerialServant: [] };
    const storedValue = localStorage.getItem(this.permissionProfilesStorageKey);

    if (!storedValue) {
      return emptyProfiles;
    }

    try {
      const storedProfiles = JSON.parse(storedValue) as Partial<StoredPermissionProfiles>;
      return {
        elder: this.normalizeStoredAssignmentTypeIds(storedProfiles.elder),
        ministerialServant: this.normalizeStoredAssignmentTypeIds(storedProfiles.ministerialServant),
      };
    } catch {
      localStorage.removeItem(this.permissionProfilesStorageKey);
      return emptyProfiles;
    }
  }

  private normalizeStoredAssignmentTypeIds(value: unknown): number[] {
    if (!Array.isArray(value)) {
      return [];
    }

    return [...new Set(value.filter((item): item is number => typeof item === "number" && Number.isInteger(item) && item > 0))];
  }

  private assignmentTypePermissionsValidator(control: AbstractControl): ValidationErrors | null {
    const permissions = control.value as AssignmentTypePermission[] | null;

    if (!Array.isArray(permissions)) {
      return { assignmentTypePermissions: true };
    }

    const hasInvalidPermission = permissions.some(
      (permission) => !permission.assignmentTypeId || !permission.assignmentTypeDescription || typeof permission.enabled !== "boolean",
    );

    return hasInvalidPermission ? { assignmentTypePermissions: true } : null;
  }

  private integerValidator(control: AbstractControl): ValidationErrors | null {
    const value = control.value;
    return value === null || value === "" || (String(value).trim() !== "" && /^-?\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)))
      ? null : { integer: true };
  }

  private documentNumberValidator(control: AbstractControl): ValidationErrors | null {
    const value = control.value;
    return value === null || value === "" || (/^(0|[1-9]\d*)$/.test(String(value)) && Number.isSafeInteger(Number(value)))
      ? null : { documentNumber: true };
  }

  private buildPublisherPayload(): Publisher {
    const values = this.formulario.getRawValue();
    const congregationId = values.congregationId ?? this.currentPublisher?.congregationId ?? this.currentPublisher?.myCongregationId ?? values.congregation?.id ?? this.congregationSelected?.id;
    const congregation =
      values.congregation ??
      this.currentPublisher?.congregation ??
      this.allCongregations.find((item) => item.id === congregationId) ??
      (this.congregationSelected?.id === congregationId ? this.congregationSelected : undefined);

    return {
      ...this.currentPublisher,
      ...values,
      fullName: this.buildFullName(values),
      documentNumber: values.documentNumber === null || values.documentNumber === "" ? null : Number(values.documentNumber),
      frequency: values.frequency === null || values.frequency === "" ? null : Number(values.frequency),
      congregation,
      congregationId,
      myCongregationId: congregationId,
      designations: this.currentPublisher?.designations ?? [],
      assignmentTypePermissions: this.getAssignmentTypePermissions(values.id),
    };
  }

  private resolveCongregationId(publisher?: Publisher): number | null {
    return publisher?.congregation?.id ?? publisher?.congregationId ?? publisher?.myCongregationId ?? this.congregationSelected?.id ?? null;
  }

  private buildFullName(values: any): string {
    const nameParts = [values.firstName, values.secondName, values.lastName, values.surname].filter(Boolean);
    const generatedFullName = nameParts.join(" ").trim();
    const currentFullName = values.fullName ?? this.currentPublisher?.fullName ?? "";
    const hasIncompleteNameParts = !values.surname && !values.lastName;

    if (this.currentPublisher?.id && hasIncompleteNameParts && this.wordCount(currentFullName) > this.wordCount(generatedFullName)) {
      return currentFullName;
    }

    return generatedFullName || currentFullName;
  }

  private wordCount(value: string): number {
    return value.trim().split(/\s+/).filter(Boolean).length;
  }

  private getFormValidationMessage(): string {
    const messages: string[] = [];

    if (this.hasControlError("firstName", "required")) {
      messages.push("El primer nombre es requerido");
    }

    if (this.hasControlError("documentType", "required")) {
      messages.push("El tipo de documento es requerido");
    }

    if (this.hasControlError("gender", "required")) {
      messages.push("El género es requerido");
    }

    if (this.hasControlError("congregationId", "required")) {
      messages.push("La congregación es requerida");
    }

    if (this.hasControlError("email", "email")) {
      messages.push("El correo electrónico no tiene un formato válido");
    }

    if (this.formulario.get("documentNumber")?.invalid) {
      messages.push("El número de documento debe ser un entero seguro sin ceros iniciales");
    }

    if (this.formulario.get("frequency")?.invalid) {
      messages.push("El intervalo debe ser un número entero seguro de días");
    }

    if (this.formulario.get("assignmentTypePermissions")?.invalid) {
      messages.push("Los permisos de asignación no están completos");
    }

    return messages.join(". ");
  }

  private hasControlError(controlName: string, errorName: string): boolean {
    return Boolean(this.formulario.get(controlName)?.hasError(errorName));
  }

  private getErrorMessage(error: ApiErrorResponse | string | any, fallback: string): string {
    if (typeof error === "string") {
      return error;
    }

    const fieldErrors = error?.error?.errors ?? error?.errors;

    if (Array.isArray(fieldErrors) && fieldErrors.length > 0) {
      return fieldErrors.map((item) => item.message).join(". ");
    }

    return typeof error?.error === "string" ? error.error : (error?.error?.message ?? error?.message ?? fallback);
  }
}
