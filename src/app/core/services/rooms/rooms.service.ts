import { HttpClient, HttpContext } from '@angular/common/http';
import { HANDLE_OPERATION_ERRORS } from '../../interceptor/operation-errors.context';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Servers } from '../../constants/servers';
import { Room } from '../../interfaces/reuniones.interface';

@Injectable({
  providedIn: 'root'
})
export class RoomsService {
  private server = Servers.URL
  constructor(private httpClient: HttpClient) { }
  
  getAllRoomsByCongregation(congregationId: number): Observable<Room[]> {
    const url = `${this.server}/rooms/${congregationId}`
    return this.httpClient.get<Room[]>(url)
  }

  createAuxiliaryRoom(congregationId: number): Observable<{ message: string }> {
    return this.httpClient.post<{ message: string }>(`${this.server}/rooms/auxiliary`, { congregationId }, { context: new HttpContext().set(HANDLE_OPERATION_ERRORS, true) });
  }

  save(room: { id?: number; room: string; congregation: { id: number } }): Observable<Room> {
    const options = { context: new HttpContext().set(HANDLE_OPERATION_ERRORS, true) };
    return room.id ? this.httpClient.put<Room>(`${this.server}/rooms`, room, options) : this.httpClient.post<Room>(`${this.server}/rooms`, room, options);
  }

  delete(id: number): Observable<string> {
    return this.httpClient.delete(`${this.server}/rooms`, { body: { id }, responseType: 'text', context: new HttpContext().set(HANDLE_OPERATION_ERRORS, true) });
  }

}
