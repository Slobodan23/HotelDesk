import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { Rezervacija, Soba, StatusRezervacije, Tiket, TipTiketa } from '../../../models';
import { AuthService } from '../../../services/auth.service';
import { DeskService } from '../../../services/desk.service';
import { Strane } from '../strane/strane';
import { Stranicenje } from '../strane/stranicenje';
import { STATUS_REZERVACIJE, STATUS_TIKETA, TIP_TIKETA, brojNoci, danas } from '../oznake';

interface StanjeSobe {
  naziv: string;
  spremna: boolean;
}

interface Akcija {
  naziv: string;
  status: StatusRezervacije;
  glavna: boolean;
}

@Component({
  selector: 'app-recepcija',
  imports: [ReactiveFormsModule, Strane],
  templateUrl: './recepcija.html',
  styleUrl: './recepcija.css'
})
export class Recepcija {
  private readonly desk = inject(DeskService);
  private readonly hotelId = inject(AuthService).korisnik()?.hotelId ?? null;

  protected readonly status = STATUS_REZERVACIJE;
  protected readonly brojNoci = brojNoci;
  protected readonly datum = signal(danas());
  protected readonly dolasci = signal<Rezervacija[]>([]);
  protected readonly odlasci = signal<Rezervacija[]>([]);
  protected readonly ucitavanje = signal(true);
  protected readonly greska = signal<string | null>(null);
  protected readonly radi = signal<number | null>(null);

  protected readonly statusTiketa = STATUS_TIKETA;
  protected readonly tipTiketa = TIP_TIKETA;
  protected readonly danas = danas();
  protected readonly jeDanas = computed(() => this.datum() === this.danas);
  protected readonly sobe = signal<Soba[]>([]);
  protected readonly tiketi = signal<Tiket[]>([]);
  protected readonly otvoreniTiketi = computed(() => this.tiketi().filter((t) => t.status !== 'ZATVOREN'));
  protected readonly sTiketi = new Stranicenje(this.otvoreniTiketi);

  private readonly sobaPoId = computed(() => new Map(this.sobe().map((s) => [s.id, s])));
  private readonly sobeSaKvarom = computed(
    () => new Set(this.otvoreniTiketi().filter((t) => t.tipTiketa === 'PRIJAVA_PROBLEMA' && t.sobaId != null).map((t) => t.sobaId))
  );

  protected readonly premestanjeId = signal<number | null>(null);
  protected readonly ponude = signal<Soba[]>([]);
  protected readonly ucitavaPonude = signal(false);
  protected readonly izabranaSoba = signal('');
  protected readonly greskaPremestanja = signal<string | null>(null);
  protected readonly formaTiketa = signal(false);
  protected readonly poslatTiket = signal(false);
  protected readonly cuvaTiket = signal(false);
  protected readonly greskaTiketa = signal<string | null>(null);

  protected readonly tiketForma = inject(FormBuilder).nonNullable.group({
    tipTiketa: ['PRIJAVA_PROBLEMA' as TipTiketa, Validators.required],
    sobaId: [''],
    sadrzaj: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(2000)]]
  });

  protected readonly sDolasci = new Stranicenje(this.dolasci);
  protected readonly sOdlasci = new Stranicenje(this.odlasci);

  protected readonly brojke = computed(() => ({
    dolazaka: this.dolasci().filter((r) => r.status !== 'OTKAZANA').length,
    prijavljeno: this.dolasci().filter((r) => r.status === 'PRIJAVLJEN').length,
    odlazaka: this.odlasci().filter((r) => r.status !== 'OTKAZANA').length,
    odjavljeno: this.odlasci().filter((r) => r.status === 'ODJAVLJEN').length
  }));

  constructor() {
    this.ucitaj();
    this.ucitajTikete();
  }

  protected naDanas(): void {
    this.promeniDatum(this.danas);
  }

  protected otvoriTiket(): void {
    this.formaTiketa.set(!this.formaTiketa());
    this.tiketForma.reset();
    this.poslatTiket.set(false);
    this.greskaTiketa.set(null);
  }

  protected sacuvajTiket(): void {
    this.poslatTiket.set(true);
    this.greskaTiketa.set(null);
    if (this.tiketForma.invalid || this.hotelId == null) {
      return;
    }
    const v = this.tiketForma.getRawValue();
    this.cuvaTiket.set(true);
    this.desk
      .kreirajTiket({ hotelId: this.hotelId, tipTiketa: v.tipTiketa, sobaId: v.sobaId ? Number(v.sobaId) : null, sadrzaj: v.sadrzaj.trim() })
      .subscribe({
        next: (tiket) => {
          this.cuvaTiket.set(false);
          this.tiketi.update((lista) => [tiket, ...lista]);
          this.formaTiketa.set(false);
        },
        error: (e: HttpErrorResponse) => {
          this.cuvaTiket.set(false);
          this.greskaTiketa.set(e.error?.message ?? 'Tiket nije napravljen. Pokušaj ponovo.');
        }
      });
  }

  protected promeniDatum(vrednost: string): void {
    if (vrednost) {
      this.datum.set(vrednost);
      this.ucitaj();
    }
  }

  protected stanjeSobe(r: Rezervacija): StanjeSobe {
    const soba = this.sobaPoId().get(r.sobaId);
    if (!soba) {
      return { naziv: 'Nedostupna', spremna: false };
    }
    if (this.sobeSaKvarom().has(soba.id)) {
      return { naziv: 'Kvar', spremna: false };
    }
    switch (soba.status) {
      case 'SLOBODNA':
        return { naziv: 'Spremna', spremna: true };
      case 'U_PRIPREMI':
        return { naziv: 'Čeka čišćenje', spremna: false };
      case 'ZAUZETA':
        return { naziv: 'Zauzeta', spremna: false };
      default:
        return { naziv: 'Nedostupna', spremna: false };
    }
  }

  protected mozePremestanje(r: Rezervacija): boolean {
    return (r.status === 'KREIRANA' || r.status === 'POTVRDJENA') && !this.stanjeSobe(r).spremna;
  }

  protected otvoriPremestanje(r: Rezervacija): void {
    if (r.id == null || this.hotelId == null) {
      return;
    }
    this.premestanjeId.set(r.id);
    this.ponude.set([]);
    this.izabranaSoba.set('');
    this.greskaPremestanja.set(null);
    this.ucitavaPonude.set(true);
    this.desk.slobodneSobe(this.hotelId, r.datumDolaska, r.datumOdlaska, r.brojGostiju).subscribe({
      next: (sobe) => {
        const kvar = this.sobeSaKvarom();
        this.ponude.set(sobe.filter((s) => s.status === 'SLOBODNA' && !kvar.has(s.id) && s.id !== r.sobaId));
        this.ucitavaPonude.set(false);
      },
      error: () => {
        this.greskaPremestanja.set('Slobodne sobe ne mogu da se učitaju.');
        this.ucitavaPonude.set(false);
      }
    });
  }

  protected potvrdiPremestanje(r: Rezervacija): void {
    if (r.id == null || !this.izabranaSoba()) {
      this.greskaPremestanja.set('Izaberi sobu.');
      return;
    }
    this.radi.set(r.id);
    this.greskaPremestanja.set(null);
    this.desk.premestiRezervaciju(r.id, Number(this.izabranaSoba())).subscribe({
      next: () => {
        this.radi.set(null);
        this.premestanjeId.set(null);
        this.ucitaj();
      },
      error: (e: HttpErrorResponse) => {
        this.radi.set(null);
        this.greskaPremestanja.set(e.error?.message ?? 'Premeštanje nije uspelo.');
      }
    });
  }

  protected akcijaDolaska(r: Rezervacija): Akcija | null {
    if (r.status === 'KREIRANA') {
      return { naziv: 'Potvrdi', status: 'POTVRDJENA', glavna: false };
    }
    if (r.status === 'POTVRDJENA' && this.stanjeSobe(r).spremna) {
      return { naziv: 'Prijavi gosta', status: 'PRIJAVLJEN', glavna: true };
    }
    return null;
  }

  protected akcijaOdlaska(r: Rezervacija): Akcija | null {
    return r.status === 'PRIJAVLJEN' ? { naziv: 'Odjavi gosta', status: 'ODJAVLJEN', glavna: true } : null;
  }

  protected izvrsi(r: Rezervacija, akcija: Akcija): void {
    if (r.id == null) {
      return;
    }
    this.radi.set(r.id);
    this.greska.set(null);
    this.desk.promeniStatusRezervacije(r.id, akcija.status).subscribe({
      next: () => {
        this.radi.set(null);
        this.ucitaj();
        this.ucitajTikete();
      },
      error: (e) => {
        this.radi.set(null);
        this.greska.set(e.error?.message ?? 'Promena nije uspela. Pokušaj ponovo.');
      }
    });
  }

  private ucitaj(): void {
    if (this.hotelId == null) {
      this.greska.set('Nalog nije povezan sa hotelom.');
      this.ucitavanje.set(false);
      return;
    }
    this.ucitavanje.set(true);
    forkJoin([this.desk.dolasci(this.hotelId, this.datum()), this.desk.odlasci(this.hotelId, this.datum())]).subscribe({
      next: ([dolasci, odlasci]) => {
        this.dolasci.set(dolasci);
        this.sDolasci.naPocetak();
        this.sOdlasci.naPocetak();
        this.odlasci.set(odlasci);
        this.ucitavanje.set(false);
      },
      error: () => {
        this.greska.set('Rezervacije ne mogu da se učitaju. Proveri da li je server pokrenut.');
        this.ucitavanje.set(false);
      }
    });
  }

  private ucitajTikete(): void {
    if (this.hotelId == null) {
      return;
    }
    forkJoin([this.desk.tiketiHotela(this.hotelId), this.desk.sobe(this.hotelId)]).subscribe({
      next: ([tiketi, sobe]) => {
        this.tiketi.set(tiketi);
        this.sobe.set(sobe.sort((a, b) => a.brojSobe - b.brojSobe));
      },
      error: () => this.greska.set('Tiketi ne mogu da se učitaju.')
    });
  }
}
