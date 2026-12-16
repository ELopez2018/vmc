import { HttpClient, HttpContext } from "@angular/common/http";
import { HANDLE_OPERATION_ERRORS } from "../../interceptor/operation-errors.context";
import { Injectable } from "@angular/core";
import { Servers, Apis } from "../../constants/servers";
import { Observable } from "rxjs";
import { Congregation } from "../../interfaces/reuniones.interface";

export interface CongregationCreateRequest {
  name: string;
  number: string;
  day: number;
  hour: string;
  acctive: boolean;
  weekendDay?: number | null;
  weekendTime?: string | null;
  fontColorPublisher?: string | null;
}

@Injectable({
  providedIn: "root",
})
export class CongregationsService {
  private server = Servers.URL;
  private api = Apis;
  constructor(private httpClient: HttpClient) {}

  getAllCongregations(): Observable<Congregation[]> {
    const url = `${this.server}${this.api.CONGREGATIONS}`;
    return this.httpClient.get<Congregation[]>(url);
  }

  create(congregation: CongregationCreateRequest): Observable<Congregation[]> {
    return this.httpClient.post<Congregation[]>(`${this.server}${this.api.CONGREGATIONS}`, [congregation], { context: new HttpContext().set(HANDLE_OPERATION_ERRORS, true) });
  }

  getById(id: number): Observable<Congregation> {
    const url = `${this.server}${this.api.CONGREGATIONS}/by-id`;
    return this.httpClient.get<Congregation>(url, { params: { assignment: 'consulta', congregationId: id } });
  }

  updateActivity(congregation: Congregation, acctive: boolean): Observable<Congregation> {
    return this.update({
      id: congregation.id,
      name: congregation.name,
      number: congregation.number,
      day: congregation.day,
      hour: congregation.hour,
      midweekDayNext: congregation.midweekDayNext ?? null,
      midweekTimeNext: congregation.midweekTimeNext ?? null,
      midweekChangeFrom: congregation.midweekChangeFrom ?? null,
      weekendDay: congregation.weekendDay ?? null,
      weekendTime: congregation.weekendTime ?? null,
      weekendDayNext: congregation.weekendDayNext ?? null,
      weekendTimeNext: congregation.weekendTimeNext ?? null,
      weekendChangeFrom: congregation.weekendChangeFrom ?? null,
      fontColorPublisher: congregation.fontColorPublisher ?? null,
      acctive,
    });
  }

  update(congregation: Congregation): Observable<Congregation> {
    return this.httpClient.put<Congregation>(`${this.server}${this.api.CONGREGATIONS}/${congregation.id}`, congregation, { context: new HttpContext().set(HANDLE_OPERATION_ERRORS, true) });
  }

  recalculate(id: number, date: string): Observable<string> {
    return this.httpClient.get(`${this.server}${this.api.CONGREGATIONS}/update`, { params: { fecha: date, congregacionId: id }, responseType: 'text', context: new HttpContext().set(HANDLE_OPERATION_ERRORS, true) });
  }
}
