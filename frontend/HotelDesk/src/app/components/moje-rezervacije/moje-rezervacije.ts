import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Rezervacija } from '../../models';
import { GostService } from '../../services/gost.service';
import { STATUS_REZERVACIJE, brojNoci, danas } from '../desk/oznake';

@Component({
  selector: 'app-moje-rezervacije',
  imports: [RouterLink],
  templateUrl: './moje-rezervacije.html',
  styleUrl: './moje-rezervacije.css'
})
export class MojeRezervacije {
  private readonly gost = inject(GostService);

  readonly nova = input<string>();

  protected readonly status = STATUS_REZERVACIJE;
  protected readonly brojNoci = brojNoci;
  protected readonly rezervacije = signal<Rezervacija[]>([]);
  protected readonly ucitavanje = signal(true);
  protected readonly greska = signal<string | null>(null);
  protected readonly otkazivanjeId = signal<number | null>(null);
  protected readonly radi = signal(false);

  protected readonly predstojece = computed(() =>
    this.rezervacije()
      .filter((r) => r.status === 'KREIRANA' || r.status === 'POTVRDJENA' || r.status === 'PRIJAVLJEN')
      .sort((a, b) => a.datumDolaska.localeCompare(b.datumDolaska))
  );

  protected readonly prosle = computed(() =>
    this.rezervacije()
      .filter((r) => r.status === 'ODJAVLJEN' || r.status === 'OTKAZANA')
      .sort((a, b) => b.datumDolaska.localeCompare(a.datumDolaska))
  );

  constructor() {
    this.gost.mojeRezervacije().subscribe({
      next: (r) => {
        this.rezervacije.set(r);
        this.ucitavanje.set(false);
      },
      error: () => {
        this.greska.set('Rezervacije ne mogu da se učitaju. Proveri da li je server pokrenut.');
        this.ucitavanje.set(false);
      }
    });
  }

  protected jeNova(r: Rezervacija): boolean {
    return String(r.id) === this.nova();
  }

  protected mozeOtkazivanje(r: Rezervacija): boolean {
    return (r.status === 'KREIRANA' || r.status === 'POTVRDJENA') && r.datumDolaska > danas();
  }

  protected otkazi(r: Rezervacija): void {
    if (r.id == null) {
      return;
    }
    this.radi.set(true);
    this.greska.set(null);
    this.gost.otkazi(r.id).subscribe({
      next: (izmenjena) => {
        this.radi.set(false);
        this.otkazivanjeId.set(null);
        this.rezervacije.update((lista) => lista.map((x) => (x.id === izmenjena.id ? izmenjena : x)));
      },
      error: (e: HttpErrorResponse) => {
        this.radi.set(false);
        this.greska.set(e.error?.message ?? 'Otkazivanje nije uspelo.');
      }
    });
  }
}
