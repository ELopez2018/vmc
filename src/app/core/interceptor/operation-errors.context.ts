import { HttpContextToken } from "@angular/common/http";

export const HANDLE_OPERATION_ERRORS = new HttpContextToken<boolean>(() => false);
