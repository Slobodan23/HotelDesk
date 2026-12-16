package com.hoteldesk.backend.services;

import com.hoteldesk.backend.DTO.SobaDTO;
import com.hoteldesk.backend.exception.BadRequestException;
import com.hoteldesk.backend.exception.ConflictException;
import com.hoteldesk.backend.exception.NotFoundException;
import com.hoteldesk.backend.model.Hotel;
import com.hoteldesk.backend.model.Soba;
import com.hoteldesk.backend.model.StatusSobe;
import com.hoteldesk.backend.model.StatusTiketa;
import com.hoteldesk.backend.model.TipTiketa;
import com.hoteldesk.backend.repository.SobaRepository;
import com.hoteldesk.backend.repository.TiketRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class SobaService {

    private final SobaRepository sobaRepository;
    private final HotelService hotelService;
    private final TipSobeService tipSobeService;
    private final TiketRepository tiketRepository;

    public Soba getSoba(Long id) {
        return sobaRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("Soba nije pronadjena"));
    }

    public SobaDTO getById(Long id, Long korisnikId) {
        Soba soba = getSoba(id);
        if (soba.getStatus() == StatusSobe.RADOVI && !hotelService.mozeUpravljati(soba.getHotel(), korisnikId)) {
            throw new NotFoundException("Soba nije pronadjena");
        }
        return SobaDTO.from(soba);
    }

    public List<SobaDTO> findByHotel(Long hotelId, Long korisnikId) {
        boolean vidiRadove = hotelService.mozeUpravljati(hotelService.getHotel(hotelId), korisnikId);
        return sobaRepository.findByHotelIdOrderByBrojSobeAsc(hotelId).stream()
                .filter(s -> vidiRadove || s.getStatus() != StatusSobe.RADOVI)
                .map(SobaDTO::from)
                .toList();
    }

    public List<SobaDTO> findByHotelAndStatus(Long hotelId, StatusSobe status, Long korisnikId) {
        Hotel hotel = hotelService.getHotel(hotelId);
        if (status == StatusSobe.RADOVI) {
            hotelService.proveriUpravljanje(hotel, korisnikId);
        } else {
            hotelService.proveriZaposlenje(hotel, korisnikId);
        }
        return sobaRepository.findByHotelIdAndStatus(hotelId, status).stream().map(SobaDTO::from).toList();
    }

    public List<SobaDTO> slobodneSobe(Long hotelId, LocalDate datumDolaska, LocalDate datumOdlaska, int brojGostiju) {
        if (!datumOdlaska.isAfter(datumDolaska)) {
            throw new BadRequestException("Datum odlaska mora biti posle datuma dolaska");
        }
        return sobaRepository.slobodneSobe(hotelId, datumDolaska, datumOdlaska, Math.max(brojGostiju, 1))
                .stream().map(SobaDTO::from).toList();
    }

    @Transactional
    public SobaDTO kreiraj(SobaDTO dto, Long korisnikId) {
        Hotel hotel = hotelService.getHotel(dto.getHotelId());
        hotelService.proveriUpravljanje(hotel, korisnikId);
        if (sobaRepository.existsByHotelIdAndBrojSobe(hotel.getId(), dto.getBrojSobe())) {
            throw new ConflictException("Soba sa ovim brojem vec postoji u hotelu");
        }
        Soba soba = new Soba();
        soba.setHotel(hotel);
        popuni(soba, dto);
        return SobaDTO.from(sobaRepository.save(soba));
    }

    @Transactional
    public List<SobaDTO> kreirajSve(Long hotelId, List<SobaDTO> sobe, Long korisnikId) {
        Hotel hotel = hotelService.getHotel(hotelId);
        hotelService.proveriUpravljanje(hotel, korisnikId);
        Set<Integer> brojevi = new HashSet<>();
        for (SobaDTO dto : sobe) {
            if (!brojevi.add(dto.getBrojSobe())) {
                throw new ConflictException("Broj sobe " + dto.getBrojSobe() + " je unet dva puta");
            }
            if (sobaRepository.existsByHotelIdAndBrojSobe(hotelId, dto.getBrojSobe())) {
                throw new ConflictException("Soba " + dto.getBrojSobe() + " vec postoji u hotelu");
            }
        }
        return sobe.stream().map(dto -> {
            Soba soba = new Soba();
            soba.setHotel(hotel);
            popuni(soba, dto);
            return SobaDTO.from(sobaRepository.save(soba));
        }).toList();
    }

    @Transactional
    public SobaDTO izmeni(Long id, SobaDTO dto, Long korisnikId) {
        Soba soba = getSoba(id);
        hotelService.proveriUpravljanje(soba.getHotel(), korisnikId);
        if (!soba.getBrojSobe().equals(dto.getBrojSobe())
                && sobaRepository.existsByHotelIdAndBrojSobe(soba.getHotel().getId(), dto.getBrojSobe())) {
            throw new ConflictException("Soba sa ovim brojem vec postoji u hotelu");
        }
        popuni(soba, dto);
        return SobaDTO.from(soba);
    }

    @Transactional
    public SobaDTO promeniStatus(Long id, StatusSobe status, Long korisnikId) {
        Soba soba = getSoba(id);
        if (status == StatusSobe.RADOVI || soba.getStatus() == StatusSobe.RADOVI) {
            hotelService.proveriUpravljanje(soba.getHotel(), korisnikId);
        } else {
            hotelService.proveriZaposlenje(soba.getHotel(), korisnikId);
        }
        if (status == StatusSobe.SLOBODNA && soba.getStatus() == StatusSobe.U_PRIPREMI) {
            tiketRepository.findBySobaIdAndTipTiketaAndStatusNot(id, TipTiketa.ZAHTEV_ZA_CISCENJE, StatusTiketa.ZATVOREN)
                    .forEach(t -> {
                        t.setStatus(StatusTiketa.ZATVOREN);
                        t.setDatumZatvaranja(LocalDateTime.now());
                    });
        }
        soba.setStatus(status);
        return SobaDTO.from(soba);
    }

    @Transactional
    public void obrisi(Long id, Long korisnikId) {
        Soba soba = getSoba(id);
        hotelService.proveriUpravljanje(soba.getHotel(), korisnikId);
        sobaRepository.delete(soba);
        sobaRepository.flush();
    }

    private void popuni(Soba soba, SobaDTO dto) {
        soba.setBrojSobe(dto.getBrojSobe());
        soba.setSprat(dto.getSprat());
        soba.setCenaPoNoci(dto.getCenaPoNoci());
        soba.setTipSobe(tipSobeService.getTipSobe(dto.getTipSobeId()));
    }
}
