import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_URL } from '../api.config';
import { Kartica, Recenzija, Rezervacija, Soba } from '../models';

@Injectable({ providedIn: 'root' })
export class GostService {
  private readonly http = inject(HttpClient);

  slobodneSobe(hotelId: number, datumDolaska: string, datumOdlaska: string, brojGostiju: number): Observable<Soba[]> {
    return this.http.get<Soba[]>(`${API_URL}/hoteli/${hotelId}/sobe/slobodne`, {
      params: { datumDolaska, datumOdlaska, brojGostiju }
    });
  }

  recenzije(hotelId: number): Observable<Recenzija[]> {
    return this.http.get<Recenzija[]>(`${API_URL}/hoteli/${hotelId}/recenzije`);
  }

  rezervisi(rezervacija: Rezervacija): Observable<Rezervacija> {
    return this.http.post<Rezervacija>(`${API_URL}/rezervacije`, rezervacija);
  }

  mojeRezervacije(): Observable<Rezervacija[]> {
    return this.http.get<Rezervacija[]>(`${API_URL}/rezervacije/moje`);
  }

  otkazi(id: number): Observable<Rezervacija> {
    return this.http.patch<Rezervacija>(`${API_URL}/rezervacije/${id}/otkazi`, {});
  }

  kartice(): Observable<Kartica[]> {
    return this.http.get<Kartica[]>(`${API_URL}/kartice`);
  }

  dodajKarticu(kartica: Kartica): Observable<Kartica> {
    return this.http.post<Kartica>(`${API_URL}/kartice`, kartica);
  }
}
