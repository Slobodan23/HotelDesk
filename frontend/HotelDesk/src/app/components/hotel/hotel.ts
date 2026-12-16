import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Observable, map, of, switchMap } from 'rxjs';
import { Hotel as HotelModel, Kartica, NacinPlacanja, Recenzija, Soba } from '../../models';
import { AuthService } from '../../services/auth.service';
import { GostService } from '../../services/gost.service';
import { HotelService } from '../../services/hotel.service';
import { SLIKE_GRADOVA } from '../pocetna/pocetna';

const NOVA_KARTICA = 'nova';

function uIsoDatum(datum: Date): string {
  const m = String(datum.getMonth() + 1).padStart(2, '0');
  const d = String(datum.getDate()).padStart(2, '0');
  return `${datum.getFullYear()}-${m}-${d}`;
}

function dodajDane(iso: string, dani: number): string {
  const [g, m, d] = iso.split('-').map(Number);
  return uIsoDatum(new Date(g, m - 1, d + dani));
}

@Component({
  selector: 'app-hotel',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './hotel.html',
  styleUrl: './hotel.css'
})
export class Hotel implements OnInit {
  private readonly hotelService = inject(HotelService);
  private readonly gost = inject(GostService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder).nonNullable;
  protected readonly auth = inject(AuthService);

  readonly id = input.required<string>();
  readonly dolazak = input<string>();
  readonly odlazak = input<string>();
  readonly gosti = input<string>();

  protected readonly novaKartica = NOVA_KARTICA;
  protected readonly danas = uIsoDatum(new Date());
  protected readonly hotel = signal<HotelModel | null>(null);
  protected readonly recenzije = signal<Recenzija[]>([]);
  protected readonly sobe = signal<Soba[] | null>(null);
  protected readonly kartice = signal<Kartica[]>([]);
  protected readonly izabrana = signal<Soba | null>(null);
  protected readonly greska = signal<string | null>(null);
  protected readonly greskaPretrage = signal<string | null>(null);
  protected readonly greskaRezervacije = signal<string | null>(null);
  protected readonly trazi = signal(false);
  protected readonly cuva = signal(false);
  protected readonly poslato = signal(false);

  protected readonly pretraga = this.fb.group({
    dolazak: ['', Validators.required],
    odlazak: ['', Validators.required],
    gosti: [2, [Validators.required, Validators.min(1), Validators.max(8)]]
  });

  protected readonly rezervacija = this.fb.group({
    nacinPlacanja: ['GOTOVINA' as NacinPlacanja],
    karticaId: [''],
    imeNosioca: [''],
    brojKartice: [''],
    mesecIsteka: [''],
    godinaIsteka: ['']
  });

  protected readonly slika = computed(() => SLIKE_GRADOVA[this.hotel()?.adresa.gradNaziv ?? ''] ?? null);
  protected readonly jeGost = computed(() => this.auth.korisnik()?.uloga === 'GOST');
  protected readonly poslednjeRecenzije = computed(() =>
    [...this.recenzije()].sort((a, b) => (b.datum ?? '').localeCompare(a.datum ?? '')).slice(0, 3)
  );
  protected readonly povratak = computed(() => this.router.url);
  protected readonly brojNoci = signal(0);

  ngOnInit(): void {
    const id = Number(this.id());
    this.hotelService.getById(id).subscribe({
      next: (h) => this.hotel.set(h),
      error: () => this.greska.set('Hotel nije pronađen.')
    });
    this.gost.recenzije(id).subscribe({ next: (r) => this.recenzije.set(r) });
    if (this.jeGost()) {
      this.gost.kartice().subscribe({ next: (k) => this.kartice.set(k) });
    }
    const dolazak = this.dolazak() ?? '';
    const odlazak = this.odlazak() ?? '';
    this.pretraga.patchValue({ dolazak, odlazak, gosti: Number(this.gosti()) || 2 });
    if (dolazak && odlazak) {
      this.traziSobe();
    }
  }

  protected promenaDolaska(): void {
    const { dolazak, odlazak } = this.pretraga.getRawValue();
    if (dolazak && (!odlazak || odlazak <= dolazak)) {
      this.pretraga.controls.odlazak.setValue(dodajDane(dolazak, 1));
    }
  }

  protected minOdlazak(): string {
    return dodajDane(this.pretraga.controls.dolazak.value || this.danas, 1);
  }

  protected traziSobe(): void {
    const { dolazak, odlazak, gosti } = this.pretraga.getRawValue();
    this.greskaPretrage.set(null);
    this.izabrana.set(null);
    if (!dolazak || !odlazak) {
      this.greskaPretrage.set('Izaberi dan dolaska i dan odlaska.');
      return;
    }
    if (dolazak < this.danas) {
      this.greskaPretrage.set('Dan dolaska ne može biti u prošlosti.');
      return;
    }
    if (odlazak <= dolazak) {
      this.greskaPretrage.set('Dan odlaska mora biti posle dana dolaska.');
      return;
    }
    if (!gosti || gosti < 1 || gosti > 8) {
      this.greskaPretrage.set('Broj gostiju je od 1 do 8.');
      return;
    }
    this.router.navigate([], { queryParams: { dolazak, odlazak, gosti }, replaceUrl: true });
    this.brojNoci.set(Math.round((new Date(odlazak).getTime() - new Date(dolazak).getTime()) / 86400000));
    this.trazi.set(true);
    this.gost.slobodneSobe(Number(this.id()), dolazak, odlazak, gosti).subscribe({
      next: (sobe) => {
        this.sobe.set(sobe);
        this.trazi.set(false);
      },
      error: (e: HttpErrorResponse) => {
        this.sobe.set(null);
        this.trazi.set(false);
        this.greskaPretrage.set(e.error?.message ?? 'Sobe ne mogu da se učitaju.');
      }
    });
  }

  protected izaberi(soba: Soba): void {
    this.izabrana.set(soba);
    this.poslato.set(false);
    this.greskaRezervacije.set(null);
    this.rezervacija.reset({ nacinPlacanja: 'GOTOVINA', karticaId: this.kartice()[0]?.id != null ? String(this.kartice()[0].id) : NOVA_KARTICA });
    setTimeout(() => document.getElementById('rezervacija')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  protected ukupno(soba: Soba): number {
    return Math.round(soba.cenaPoNoci * this.brojNoci() * 100) / 100;
  }

  protected greskaKartice(): string | null {
    const v = this.rezervacija.getRawValue();
    if (v.nacinPlacanja !== 'KARTICA' || v.karticaId !== NOVA_KARTICA) {
      return null;
    }
    if (!v.imeNosioca.trim()) {
      return 'Upiši ime nosioca kartice.';
    }
    if (!/^\d{13,19}$/.test(v.brojKartice.replace(/\s/g, ''))) {
      return 'Broj kartice ima 13 do 19 cifara.';
    }
    const mesec = Number(v.mesecIsteka);
    const godina = Number(v.godinaIsteka);
    if (!mesec || mesec < 1 || mesec > 12 || !godina) {
      return 'Upiši mesec i godinu isteka.';
    }
    const sada = new Date();
    if (godina < sada.getFullYear() || (godina === sada.getFullYear() && mesec < sada.getMonth() + 1)) {
      return 'Kartica je istekla.';
    }
    return null;
  }

  protected rezervisi(): void {
    const soba = this.izabrana();
    this.poslato.set(true);
    this.greskaRezervacije.set(null);
    if (!soba?.id || this.greskaKartice()) {
      return;
    }
    const v = this.rezervacija.getRawValue();
    const { dolazak, odlazak, gosti } = this.pretraga.getRawValue();
    const kartica$: Observable<number | undefined> =
      v.nacinPlacanja !== 'KARTICA'
        ? of(undefined)
        : v.karticaId !== NOVA_KARTICA
          ? of(Number(v.karticaId))
          : this.gost
              .dodajKarticu({
                imeNosioca: v.imeNosioca.trim(),
                brojKartice: v.brojKartice.replace(/\s/g, ''),
                mesecIsteka: Number(v.mesecIsteka),
                godinaIsteka: Number(v.godinaIsteka)
              })
              .pipe(map((k) => k.id));
    this.cuva.set(true);
    kartica$
      .pipe(
        switchMap((karticaId) =>
          this.gost.rezervisi({
            sobaId: soba.id!,
            datumDolaska: dolazak,
            datumOdlaska: odlazak,
            brojGostiju: gosti,
            nacinPlacanja: v.nacinPlacanja,
            karticaId
          })
        )
      )
      .subscribe({
        next: (r) => this.router.navigate(['/moje-rezervacije'], { queryParams: { nova: r.id } }),
        error: (e: HttpErrorResponse) => {
          this.cuva.set(false);
          const greske = e.error?.errors as Record<string, string> | undefined;
          this.greskaRezervacije.set(
            greske && Object.keys(greske).length ? Object.values(greske).join(' ') : (e.error?.message ?? 'Rezervacija nije uspela. Pokušaj ponovo.')
          );
        }
      });
  }
}
