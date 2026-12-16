import { Congregation, Meeting } from "../core/interfaces/reuniones.interface";
import { isCircuitOverseerVisit } from "../core/utils/program-event.util";
export class Utils {
  public static midweekDayForWeek(week: any, congregation: Congregation | null | undefined, fallback: number): number {
    if (congregation?.midweekDayNext == null || !congregation.midweekChangeFrom) return fallback;
    const date = Array.isArray(week) ? new Date(Date.UTC(week[0], week[1] - 1, week[2])) : new Date(week);
    if (Number.isNaN(date.getTime())) return fallback;
    const mondayOffset = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - mondayOffset + ((congregation.midweekDayNext + 6) % 7));
    return date.toISOString().slice(0, 10) >= congregation.midweekChangeFrom ? congregation.midweekDayNext : fallback;
  }

  public static showDayOfMeeting(fechaSemana: any, meetingDay: number, onlyMonth: boolean = false, event?: string | null) {
    const fecha = Array.isArray(fechaSemana) ? new Date(Date.UTC(fechaSemana[0], fechaSemana[1] - 1, fechaSemana[2])) : new Date(fechaSemana);
    const effectiveMeetingDay = isCircuitOverseerVisit(event) ? 2 : meetingDay;

    // La visita del superintendente de circuito siempre se celebra el martes.
    const mondayOffset = (fecha.getUTCDay() + 6) % 7;
    fecha.setUTCDate(fecha.getUTCDate() - mondayOffset + ((effectiveMeetingDay + 6) % 7));

    const dia = fecha.getUTCDate().toString().padStart(2, "0");
    const mesIndex = fecha.getUTCMonth(); // 0 - 11
    const año = fecha.getUTCFullYear();

    const meses = ["ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO", "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"];

    const mesNombre = meses[mesIndex];
    const mesNumero = (mesIndex + 1).toString().padStart(2, "0");

    return onlyMonth ? `${dia} DE ${mesNombre}` : `${dia}-${mesNumero}-${año}`;
  }

  public static adapterTime(dateTime: any) {
    let horas: any;
    let minutos: any;
    let prefijo = "";
    if (!dateTime) {
      return "0.00";
    }
    if (typeof dateTime != "string") {
      prefijo = "0";
      horas = dateTime[0];
      minutos = dateTime[1];
    } else {
      prefijo = "0";
      const tiempo = dateTime.split(":").slice(0, 2);
      horas = tiempo[0];
      minutos = tiempo[1];
    }
    let newHora = horas;
    if (newHora >= 13) {
      newHora -= 12;
    }
    return `${newHora}:${minutos > 9 ? minutos : prefijo + parseInt(minutos)}`;
  }

  public static showFirstDateOfWeek(fechaSemana: any) {
    return true;
  }
}
