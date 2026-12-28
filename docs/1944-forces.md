# Equipment in the 1944 browser missions

Each mission specifies equipment in `field/campaigns1944/`. The game draws
on a 12-slot player force. A slot can represent a detachment, a vehicle or
support from a larger formation. The positions, strengths and quantities
below are scenario choices unless a source gives that exact allocation.

Campaign survivors carry their experience and replenished strength into the
same numbered slot. The next mission issues its own equipment. This lets
the Normandy campaign switch national forces. It does not imply that
individual soldiers transferred between those armies. Loading an existing
battle preserves its equipment. Start a new mission to see the new roster.

## Evidence by operation

- **Wolfheze.** One recce Jeep and three 6-pounders represent divisional
  reconnaissance and airlanding anti-tank support. The [C Troop diary](https://www.pegasusarchive.org/arnhem/war_recceC.htm)
  records the Jeep patrol. The [Oban battery diary](https://pegasusarchive.org/arnhem/war_2atbty.htm)
  distinguishes its light and heavy troops.
- **Arnhem Road Bridge and SS Counterstroke.** Four 6-pounder slots reflect
  [B Troop's assignment to Frost](https://paradata.org.uk/content/4663601-return-to-arnhem-40-years-on-september-1984).
  Other guns also reached the position. [O'Neill's citation](https://pegasusarchive.org/arnhem/john_joseph_oneill.htm)
  describes two guns in action. German reconnaissance uses the existing
  Sd.Kfz. 222 as a stand-in for the mixed column.
- **Oosterbeek Perimeter and Reduction.** One towed 17-pounder joins two
  or three 6-pounders and a Jeep. The [battery diary](https://pegasusarchive.org/arnhem/war_2atbty.htm)
  records gun losses, and a [photograph of X Troop's gun](https://www.pegasusarchive.org/arnhem/Photos4/Pic_German17pr.htm)
  places a 17-pounder in the perimeter.
- **Driel.** Ten infantry slots, one Daimler and one Sherman combine the Polish
  landing with subsequent British relief. The [Driel-Polen Foundation](https://www.driel-polen.nl/en/historie/de-polen-driel/)
  places Polish anti-tank teams north of the river. Its [field guide](https://www.driel-polen.nl/downloads/routekaart-EN.pdf#page=14)
  records eight Household Cavalry vehicles reaching Driel on 22 September.
  [Nine Days of Battles for Bridges](https://www.ltf-hq.com/downloads/Nine_Days_of_Battles_for_Bridges.pdf#page=172)
  identifies Daimlers. The Sherman represents later tank support.
- **Best and Son.** This map combines the [101st Airborne and British armour at Best](https://www.ibiblio.org/hyperwar/USA/USA-E-Siegfried/USA-E-Siegfried-7.html)
  with [Panzer Brigade 107 at Son](https://www.panzergrenadier.org/coverstory6c.html).
  Three Panther slots oppose three Shermans, two 6-pounders and infantry.
  The [81st Airborne study](https://mcoecbamcoepwprd01.blob.core.usgovcloudapi.net/library/DonovanPapers/wwii/STUP2/S-Z/StarkMarshall%20W.%20CPT.pdf)
  supports US airborne use of British guns.
- **Villers-Bocage.** Three Cromwells and a Firefly face three Tiger slots.
  The [local illustrated history](https://cdt14.media.tourinsoft.eu/upload/fiche-histo-Villers-Bocage-GB.pdf#page=3)
  covers the 7th Armoured Division and 101st Heavy SS Panzer Battalion.
  The Sexton represents divisional support from [5 RHA](https://film.iwmcollections.org.uk/record/2571).
- **Goodwood.** Three Sherman 75s and one Firefly follow the [29th Armoured Brigade allocation](https://erenow.org/ww/goodwood-over-the-battlefield/17.php)
  of one Firefly per four-tank troop. [Photograph B7565](https://commons.wikimedia.org/wiki/File:The_British_Army_in_the_Normandy_Campaign_1944_B7565.jpg)
  shows Sextons during the operation.
- **Mont Ormel.** The same tank split and Sexton support are estimates.
  [Polish military history](https://zbrojownia.cbw.wp.mil.pl/Content/5355/Przywracanie-pamieci-zbrojownia2.pdf#page=56)
  supports Firefly service with the Polish 1st Armoured Division in France.
  The precise mix on Hill 262 remains unverified.
- **Carpiquet.** See the [Canadian historical report](https://www.canada.ca/content/dam/themes/defence/caf/militaryhistory/dhh/reports/cmhq-reports/cmhq162.pdf#page=85)
  on Operation Windsor. Three Commonwealth Shermans join the existing M10
  and Priest. That support mix is provisional. Omaha retains the US roster.
  The six 1945 scenarios retain their existing equipment.

## From data sheets to combat

`field/theatre.js` stores the nine equipment definitions. The table gives
input plate thickness in mm at 30 degrees from normal. Velocities are
rounded to m/s. These trials used different ammunition and test standards.

| Weapon | Speed | 500 / 1000 / 1500 / 2000 yards | Basis |
| --- | ---: | --- | --- |
| Firefly and towed 17-pounder | 884 | 140 / 130 / 120 / 111 | [Mk IV/VII APCBC](https://www.theshermantank.com/wp-content/uploads/17-pounder-Mks-IV-and-VII-gun-data-PDF.pdf) applied to both guns. No APDS bonus. |
| Sherman and Cromwell 75 | 619 | 66.04 / 60.96 / 55.88 / 50.8 | [M3 M61](https://www.theshermantank.com/wp-content/uploads/M3-gun-Data.pdf), inches multiplied by 25.4. Proxy for the British QF 75. |
| 6-pounder | 821 | 85 / 74 / 63 / — | [Royal Artillery](https://ra39-45.co.uk/guns-equipment/6-pounder-gun) plain shot at 1000 yards. Outer points estimated. |
| Daimler 2-pounder | 808 | 51 / 42 / 33 / — | [Royal Artillery](https://ra39-45.co.uk/guns-equipment/2-pdr-anti-tank-gun) at 1000 yards. Outer points estimated. |

The [Tiger's Pzgr.39](https://id3486.securedata.net/fprado/armorsite/tiger1-03.htm)
uses 773 m/s and 120, 110, 100, 91, 84 mm at 100, 500, 1000, 1500,
2000 **metres**. One yard equals 0.9144 m. To match the game's effective
armour scale, divide input thickness by cos(30°) once and round. This
line-of-sight approximation omits projectile normalization, plate quality
and shatter. Metric play interpolates linearly and holds the endpoints.
Abstract play samples the first three yard distances for its range bands.

A single hull rating per face approximates protection. The [Firefly VC](https://www.theshermantank.com/wp-content/uploads/Firefly-Vc-Spec-Sheet.pdf)
provides a 50.8 mm glacis at 56° (91 mm effective) for both Sherman types
and four crew for the Firefly. The [Cromwell IV](https://onwar.com/wwii/tanks/uk/uk009cromwell4.html)
uses 57 mm at 23° from normal (62 mm effective). The [Tiger](https://www.alanhamby.com/technical.html)
uses 101/80/80 mm and 57 tonnes, over the game's default 55-tonne bridge limit.
The [Daimler](https://warwheels.net/images/DaimlerAC_MkII_DATASHEET.pdf)
uses 16/12/8 mm and 7.63 tonnes. The [towed 17-pounder](https://ra39-45.co.uk/guns-equipment/17-pounder-anti-tank-gun)
weighs about 2.1 tonnes. The [Jeep](https://paradata.org.uk/content/4663679-airborne-jeep)
uses an estimated loaded mass of 1.4 tonnes and an unarmoured MG role.
The [Sexton](https://ra39-45.co.uk/guns-equipment/25-pdr-gun-self-propelled-sexton)
uses the existing indirect-fire rules for its [25-pounder](https://ra39-45.co.uk/guns-equipment/25-pdr-gun-mark-2).

Crew stations, movement speeds in combat, AP fractions, ammunition points,
spotting, attack, defence, initiative and engagement limits are gameplay
estimates. A magazine point represents an engagement. The penetration
probability curve is also a game rule. For example, four hexes head-on
in metric mode with clear weather and no cover, the hybrid forecast rates
a Cromwell at 76 against the Tiger's 101 and a Firefly at 162 against 101.
That yields 15.3% and 96% penetration given a hit. Neither percentage is
a measured wartime kill rate.
