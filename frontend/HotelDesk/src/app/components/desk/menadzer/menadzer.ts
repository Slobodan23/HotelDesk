import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { Pol, Soba, StatusSobe, Tiket, TipZaposlenog, Zaposleni } from '../../../models';
import { AuthService } from '../../../services/auth.service';
import { DeskService } from '../../../services/desk.service';
import { STATUS_SOBE, STATUS_TIKETA, TIP_TIKETA, TIP_ZAPOSLENOG } from '../oznake';
import { Strane } from '../strane/strane';
import { Stranicenje } from '../strane/stranicenje';

function poruka(e: HttpErrorResponse, podrazumevana: string): string {
  if (e.status === 400 && e.error?.errors && Object.keys(e.error.errors).length) {
    return Object.values(e.error.errors as Record<string, string>).join(' ');
  }
  return e.error?.message ?? podrazumevana;
}

@Component({
  selector: 'app-menadzer',
  imports: [ReactiveFormsModule, Strane],
  templateUrl: './menadzer.html',
  styleUrl: './menadzer.css'
})
export class Menadzer {
  private readonly desk = inject(DeskService);
  private readonly ja = inject(AuthService).korisnik();
  private readonly hotelId = this.ja?.hotelId ?? null;

  protected readonly statusSobe = STATUS_SOBE;
  protected readonly statusi: StatusSobe[] = ['SLOBODNA', 'ZAUZETA', 'U_PRIPREMI', 'RADOVI'];
  protected readonly statusTiketa = STATUS_TIKETA;
  protected readonly tipTiketa = TIP_TIKETA;
  protected readonly tipZaposlenog = TIP_ZAPOSLENOG;
  protected readonly poslovi: TipZaposlenog[] = ['RECEPCIONER', 'CISTAC', 'MAJSTOR', 'MENADZER'];
  protected readonly sobe = signal<Soba[]>([]);
  protected readonly tiketi = signal<Tiket[]>([]);
  protected readonly zaposleni = signal<Zaposleni[]>([]);
  protected readonly ucitavanje = signal(true);
  protected readonly greska = signal<string | null>(null);
  protected readonly radi = signal<string | null>(null);

  protected readonly formaOtvorena = signal(false);
  protected readonly izmenaId = signal<number | null>(null);
  protected readonly poslato = signal(false);
  protected readonly cuva = signal(false);
  protected readonly greskaForme = signal<string | null>(null);
  protected readonly uspeh = signal<string | null>(null);
  protected readonly brisanjeId = signal<number | null>(null);
  protected readonly greskaBrisanja = signal<string | null>(null);

  protected readonly forma = inject(FormBuilder).nonNullable.group({
    ime: ['', [Validators.required, Validators.pattern(/\S/)]],
    prezime: ['', [Validators.required, Validators.pattern(/\S/)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
    brojTelefona: [''],
    pol: ['' as Pol | ''],
    tipZaposlenog: ['RECEPCIONER' as TipZaposlenog, Validators.required]
  });

  protected readonly otvoreniTiketi = computed(() =>
    this.tiketi()
      .filter((t) => t.status !== 'ZATVOREN')
      .sort((a, b) => (a.datumKreiranja ?? '').localeCompare(b.datumKreiranja ?? ''))
  );

  protected readonly cistaci = computed(() => this.zaposleni().filter((z) => z.tipZaposlenog === 'CISTAC'));
  protected readonly majstori = computed(() => this.zaposleni().filter((z) => z.tipZaposlenog === 'MAJSTOR'));

  protected readonly brojke = computed(() => {
    const sobe = this.sobe();
    const broj = (s: StatusSobe) => sobe.filter((x) => x.status === s).length;
    return {
      sobe: sobe.length,
      slobodnih: broj('SLOBODNA'),
      zauzetih: broj('ZAUZETA'),
      uPripremi: broj('U_PRIPREMI'),
      radovi: broj('RADOVI'),
      nedodeljenih: this.otvoreniTiketi().filter((t) => t.dodeljenId == null).length
    };
  });

  protected readonly sTiketi = new Stranicenje(this.otvoreniTiketi);
  protected readonly sSobe = new Stranicenje(this.sobe);
  protected readonly sZaposleni = new Stranicenje(this.zaposleni);

  constructor() {
    this.ucitaj();
  }

  protected jaSam(z: Zaposleni): boolean {
    return z.id === this.ja?.id;
  }

  protected dodeli(tiket: Tiket, vrednost: string): void {
    if (tiket.id == null || !vrednost) {
      return;
    }
    this.radi.set(`t${tiket.id}`);
    this.greska.set(null);
    this.desk.azurirajTiket(tiket.id, { dodeljenId: Number(vrednost) }).subscribe({
      next: (izmenjen) => {
        this.radi.set(null);
        this.tiketi.update((lista) => lista.map((t) => (t.id === izmenjen.id ? izmenjen : t)));
      },
      error: (e: HttpErrorResponse) => {
        this.radi.set(null);
        this.greska.set(poruka(e, 'Dodela nije uspela. Pokušaj ponovo.'));
      }
    });
  }

  protected promeniStatus(soba: Soba, polje: HTMLSelectElement): void {
    const vrednost = polje.value;
    if (soba.id == null || vrednost === soba.status) {
      return;
    }
    this.radi.set(`s${soba.id}`);
    this.greska.set(null);
    this.desk.promeniStatusSobe(soba.id, vrednost as StatusSobe).subscribe({
      next: (izmenjena) => {
        this.radi.set(null);
        this.sobe.update((lista) => lista.map((s) => (s.id === izmenjena.id ? izmenjena : s)));
      },
      error: (e: HttpErrorResponse) => {
        this.radi.set(null);
        this.greska.set(poruka(e, 'Status sobe nije promenjen.'));
        polje.value = soba.status ?? '';
      }
    });
  }

  protected noviZaposleni(): void {
    if (this.formaOtvorena() && this.izmenaId() == null) {
      this.zatvoriFormu();
      return;
    }
    this.izmenaId.set(null);
    this.forma.reset();
    this.forma.controls.tipZaposlenog.enable();
    this.podesiLozinku(false);
    this.otvoriFormu();
  }

  protected izmeni(z: Zaposleni): void {
    if (z.id == null) {
      return;
    }
    this.izmenaId.set(z.id);
    this.forma.reset({
      ime: z.ime,
      prezime: z.prezime,
      email: z.email,
      password: '',
      brojTelefona: z.brojTelefona ?? '',
      pol: z.pol ?? '',
      tipZaposlenog: z.tipZaposlenog
    });
    if (this.jaSam(z)) {
      this.forma.controls.tipZaposlenog.disable();
    } else {
      this.forma.controls.tipZaposlenog.enable();
    }
    this.podesiLozinku(true);
    this.otvoriFormu();
  }

  protected zatvoriFormu(): void {
    this.formaOtvorena.set(false);
    this.izmenaId.set(null);
    this.greskaForme.set(null);
  }

  protected neispravno(polje: 'ime' | 'prezime' | 'email' | 'password'): boolean {
    return this.poslato() && this.forma.controls[polje].invalid;
  }

  protected sacuvaj(): void {
    this.poslato.set(true);
    this.greskaForme.set(null);
    if (this.forma.invalid || this.hotelId == null) {
      return;
    }
    const v = this.forma.getRawValue();
    const podaci: Zaposleni = {
      ime: v.ime.trim(),
      prezime: v.prezime.trim(),
      email: v.email.trim(),
      password: v.password || undefined,
      brojTelefona: v.brojTelefona.trim() || undefined,
      pol: v.pol || undefined,
      tipZaposlenog: v.tipZaposlenog,
      hotelId: this.hotelId
    };
    const id = this.izmenaId();
    const zahtev = id == null ? this.desk.kreirajZaposlenog(podaci) : this.desk.izmeniZaposlenog(id, podaci);
    this.cuva.set(true);
    zahtev.subscribe({
      next: (z) => {
        this.cuva.set(false);
        this.zaposleni.update((lista) => this.sortiraj(id == null ? [...lista, z] : lista.map((x) => (x.id === z.id ? z : x))));
        this.uspeh.set(id == null ? `${z.ime} ${z.prezime} je dodat kao ${TIP_ZAPOSLENOG[z.tipZaposlenog].toLowerCase()}.` : `Izmene za ${z.ime} ${z.prezime} su sačuvane.`);
        this.zatvoriFormu();
      },
      error: (e: HttpErrorResponse) => {
        this.cuva.set(false);
        this.greskaForme.set(poruka(e, 'Izmene nisu sačuvane. Pokušaj ponovo.'));
      }
    });
  }

  protected pitajZaBrisanje(z: Zaposleni): void {
    this.brisanjeId.set(z.id ?? null);
    this.greskaBrisanja.set(null);
  }

  protected obrisi(z: Zaposleni): void {
    if (z.id == null) {
      return;
    }
    this.radi.set(`z${z.id}`);
    this.desk.obrisiZaposlenog(z.id).subscribe({
      next: () => {
        this.radi.set(null);
        this.brisanjeId.set(null);
        this.zaposleni.update((lista) => lista.filter((x) => x.id !== z.id));
        this.tiketi.update((lista) => lista.map((t) => (t.dodeljenId === z.id && t.status !== 'ZATVOREN' ? { ...t, dodeljenId: null, dodeljenImePrezime: null } : t)));
        if (this.izmenaId() === z.id) {
          this.zatvoriFormu();
        }
        this.uspeh.set(`${z.ime} ${z.prezime} više nije zaposlen u hotelu.`);
      },
      error: (e: HttpErrorResponse) => {
        this.radi.set(null);
        this.greskaBrisanja.set(poruka(e, 'Brisanje nije uspelo. Pokušaj ponovo.'));
      }
    });
  }

  private otvoriFormu(): void {
    this.poslato.set(false);
    this.greskaForme.set(null);
    this.uspeh.set(null);
    this.formaOtvorena.set(true);
    setTimeout(() => document.getElementById('forma-zaposlenog')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  private podesiLozinku(izmena: boolean): void {
    const lozinka = this.forma.controls.password;
    lozinka.setValidators(izmena ? [Validators.minLength(8)] : [Validators.required, Validators.minLength(8)]);
    lozinka.updateValueAndValidity({ emitEvent: false });
  }

  private sortiraj(lista: Zaposleni[]): Zaposleni[] {
    return lista.sort((a, b) => a.tipZaposlenog.localeCompare(b.tipZaposlenog) || a.prezime.localeCompare(b.prezime));
  }

  private ucitaj(): void {
    if (this.hotelId == null) {
      this.greska.set('Nalog nije povezan sa hotelom.');
      this.ucitavanje.set(false);
      return;
    }
    forkJoin([this.desk.sobe(this.hotelId), this.desk.tiketiHotela(this.hotelId), this.desk.zaposleni(this.hotelId)]).subscribe({
      next: ([sobe, tiketi, zaposleni]) => {
        this.sobe.set(sobe.sort((a, b) => a.brojSobe - b.brojSobe));
        this.tiketi.set(tiketi);
        this.zaposleni.set(this.sortiraj(zaposleni));
        this.ucitavanje.set(false);
      },
      error: () => {
        this.greska.set('Podaci hotela ne mogu da se učitaju. Proveri da li je server pokrenut.');
        this.ucitavanje.set(false);
      }
    });
  }
}
