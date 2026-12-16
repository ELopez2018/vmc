import { ProgramValidations } from "./program-validations.interface";

export interface Asignacion {
  tips: string;
  showtips: boolean;
  numero: number;
  title: string;
  tiempo: number;
  medida: string;
  puntoConsejo: number;
  encargado: string;
  ayudante: string;
  pos: number;
  seccion: string;
}
export type BackendTime = string | number[];
export type BackendDateTime = string | number[];

export interface Publisher {
  id: number;
  fullName: string;
  lastAssignGlobal?: string | null;
  image?: string | null;
  firstName: string;
  secondName?: string | null;
  lastName?: string | null;
  surname: string;
  birthdate?: string | null;
  frequency?: number | null;
  gender?: string | null;
  documentNumber?: number | null;
  documentType?: string | null;
  cellPhone?: string | null;
  phone?: string | null;
  email?: string | null;
  password?: string | null;
  accessCode?: string | null;
  deletedAt?: BackendDateTime | null;
  congregation?: Congregation;
  designations: Designation[];
  assignmentTypePermissions?: AssignmentTypePermission[];
  enabled?: boolean;
  authorities?: unknown[];
  accountNonLocked?: boolean;
  accountNonExpired?: boolean;
  credentialsNonExpired?: boolean;
  username?: string | null;
  myCongregationId?: number;
  congregationId?: number;
}

/** Campos que acepta POST /users. No incluye relaciones ni credenciales de la entidad. */
export interface UserSaveRequest {
  id?: number | null;
  fullName: string | null;
  firstName: string | null;
  secondName: string | null;
  lastName: string | null;
  surname: string | null;
  email: string | null;
  documentNumber: number | null;
  documentType: string | null;
  cellPhone: string | null;
  phone: string | null;
  gender: string | null;
  frequency: number | null;
  birthdate: string | null;
  congregationId: number;
  image: string | null;
}

export interface Designation {
  id: number;
  description: string;
  dateAssigned?: string | null;
}

export interface AssignmentTypePermission {
  userId?: number | null;
  assignmentTypeId: number;
  assignmentTypeDescription: string;
  assignmentTypeNumber: number | null;
  enabled: boolean;
}

export interface AssignmentType {
  id: number;
  description: string;
  number: number | null;
  type?: string | null;
  sectionMeetingId?: number | null;
  sectionMeetingTitle?: string | null;
}

export interface UserAssignmentTypeBulkUpdateRequest {
  userId: number;
  assignments: UserAssignmentTypeBulkUpdateItem[];
}

export interface UserAssignmentTypeBulkUpdateItem {
  assignmentTypeId: number;
  enabled: boolean;
}

/// news
export interface Program {
  id: number;
  meeting: Meeting;
  weekNumber: number;
  startTimeOpeningSong: BackendTime;
  startTimeIntro: BackendTime;
  startTimeIntermediateSong: BackendTime;
  startTimeFinalSong: BackendTime;
  startTimeConclusionWords: BackendTime;
  openingPrayer?: Publisher | null;
  president?: Publisher | null;
  assistantAdviser?: Publisher | null;
  finalPrayer?: Publisher | null;
  congregation: Congregation;
  weeklyPrograms: WeeklyProgram[];
  event: string | null;
  /** Solo las respuestas de escritura incluyen las validaciones de la congregación. */
  validations?: ProgramValidations[];
}

export interface ProgramFormValues {
  meetingId: number;
  congregationId: number;
  weekNumber?: number | null;
  startTimeOpeningSong?: string | null;
  startTimeIntro?: string | null;
  startTimeIntermediateSong?: string | null;
  startTimeConclusionWords?: string | null;
  startTimeFinalSong?: string | null;
  event?: string | null;
  openingPrayerId?: number | null;
  presidentId?: number | null;
  assistantAdviserId?: number | null;
  finalPrayerId?: number | null;
}

export type ProgramCreateRequest = ProgramFormValues;
export type ProgramUpdateRequest = ProgramFormValues;

export interface ProgramByWeekFilters {
  congregationId?: number | null;
  /** Formato YYYY-MM-DD. El backend lo normaliza al lunes de esa semana. */
  date?: string | null;
}

export interface Song {
  id: number;
  songNumber: number;
  title: string;
  source: string;
  createdAt: BackendDateTime;
  updatedAt: BackendDateTime;
}
export interface WeeklyProgram {
  id?: number;
  assignment: Assignment;
  responsible?: Publisher | null;
  assistant?: Publisher | null;
  congregation: Congregation;
  program: number;
  startTime?: BackendTime | null;
  room: string;
  notificationSentAt?: BackendDateTime | null;
  validations?: ProgramValidations[];
}
export interface WeeklyProgramUpsertByTitleRequest {
  weeklyProgramId?: number;
  programId: number;
  congregationId: number;
  title: string;
  number: number;
  sectionMeeting: string;
  time?: number;
  timeType: string;
  showTips: boolean;
  responsibleId?: number | null;
  assistantId?: number | null;
  startTime?: string | null;
  room: string;
}
export interface AssignmentSourceLink {
  text: string;
  url: string;
}
/** Metadatos opcionales de etapa 2. Su clasificación pertenece al backend. */
export interface AssignmentIdentityMetadata {
  /** Código del dominio; no es un ID de permiso ni la clave del request legado. */
  categoryCode?: string | null;
  /** UNKNOWN y null no prueban que la parte admita ayudante. */
  participationMode?: "PAIR" | "SOLO" | "UNKNOWN" | null;
}

export interface Assignment extends AssignmentIdentityMetadata {
  id?: number;
  time?: number;
  timeType: string;
  title: string;
  tips?: string | null;
  sectionMeeting: string;
  showTips: boolean;
  number: number;
  sourceText?: string | null;
  sourceHtml?: string | null;
  sourceLinks?: string | null;
  sourceUrl?: string | null;
  meeting: Meeting;
}

export interface Congregation {
  id: number;
  name: string;
  number: string;
  hour: string;
  day: number;
  acctive?: boolean;
  fontColorPublisher?: string | null;
  weekendDay?: number | null;
  weekendTime?: string | null;
  midweekDayNext?: number | null;
  midweekTimeNext?: string | null;
  midweekChangeFrom?: string | null;
  weekendDayNext?: number | null;
  weekendTimeNext?: string | null;
  weekendChangeFrom?: string | null;
  deletedAt?: BackendDateTime | null;
}
export interface Meeting {
  id: number;
  week: number;
  weekNumber: number;
  openingSong: string;
  introTime: number | null;
  timeType: string | null;
  intermediateSong: string;
  finalSong: string;
  url: string;
  assignmentType?: any;
  weeklyBibleReading: string;
  initialSong?: Song | null;
  middleSong?: Song | null;
  lastSong?: Song | null;
}

export interface Room {
  id: number;
  room: string;
  congregation: Congregation;
}
export interface SendNotidicationReques {
  userId: number;
  programId: number;
  templateNumber: number;
  assignmentType: string;
}

export interface DataTable {
  user: Publisher;
  programId: number;
  templateNumber: number;
  assignmentType: string;
}

export type NotifyType = "success" | "info" | "warning" | "error";

export interface NotifyOptions {
  message: string;
  title?: string;
  type?: NotifyType;

  /** default: 3500 */
  durationMs?: number;

  /** Texto del CTA opcional (ej: "Ver") */
  actionText?: string;
}

export interface FieldValidationError {
  field: string;
  message: string;
}

export interface ApiErrorResponse {
  timestamp?: number;
  status?: number;
  error?: string;
  message?: string;
  path?: string;
  errors?: FieldValidationError[];
}
