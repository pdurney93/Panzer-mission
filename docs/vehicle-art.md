# 1944 browser vehicle references

In the browser preview, select a friendly vehicle and press **V** to inspect it.
Use the arrows to cycle through friendly units. Try Villers-Bocage for the Cromwell, Firefly and Tiger, Oosterbeek for both
airlanding guns and the Jeep, and Driel for the Daimler and Sherman.

See [1944 force research](1944-forces.md) for mission allocations and combat data.

## Construction notes

Model space uses 0.25 units per metre. The new mesh code in
`field/periodVehicles.js` uses local metres and converts once per batch.
`field/theatre.js` defines the equipment keys used by each mission. The
simulation does not fetch any references. No external photos, diagrams,
textures or new third-party mesh files are distributed.

- **Airborne Jeep.** The [Airborne Assault Museum](https://paradata.org.uk/content/4663679-airborne-jeep)
  gives the 3.33 m length and 1.575 m width and describes the shortened
  bumper, absent windscreen, spare ahead of the grille and Vickers K mount.
  [TM 9-803](https://www.willys.co.rs/knjige/TM9-803.pdf), figure 1 and
  printed page 10, supplies the underlying body reference, 80-inch wheelbase
  and 49-inch wheel track.
- **QF 6-pounder.** The [Arnhem photograph](https://paradata.org.uk/archive/non-premium/photos/photos-batch-4/4524960-airborne-6-pounder-of-1st-bn-border-regiment-in-action-arnhem-1944)
  informed the low kneeling positions and trails. The [museum equipment entry](https://paradata.org.uk/content/4663333-ordnance-quick-firing-6-pounder)
  and [illustrated parts sheet](https://cdn.simba-dickie-group.de/downloads/300035005/300035005_6_Pounder_Anti_Tank_Crew.pdf)
  informed the carriage and shield silhouette. The towing configuration is omitted.
- **Cromwell IV.** The [local Villers-Bocage guide](https://cdt14.media.tourinsoft.eu/upload/fiche-histo-Villers-Bocage-GB.pdf)
  shows the square turret, fenders and side lockers. The [Tank Museum](https://tankmuseum.org/tank-nuts/tank-collection/cromwell)
  documents the 7th Armoured Division and Christie suspension. The [dimension table](https://www.wardrawings.be/WW2/Files/1-Vehicles/Allies/3-UK/03-CruiserTanks/Mk8-Cromwell/Data/Cromwell-Mk4.htm)
  gives a 6.35 m hull and 2.91 m width.
- **Sherman Firefly.** The [VC specification](https://www.theshermantank.com/wp-content/uploads/Firefly-Vc-Spec-Sheet.pdf)
  informed the 309-inch gun-forward length and rear radio. The game retains
  its existing credited Sherman hull and casting, so this is a hybrid
  representation. The longer tube, brake and turret radio box are new.
- **Sexton.** The [Goodwood photo B7565](https://commons.wikimedia.org/wiki/File:The_British_Army_in_the_Normandy_Campaign_1944_B7565.jpg)
  informed the front lockers, spare links, driver's opening and gun shield.
  [Royal Artillery reference](https://ra39-45.co.uk/guns-equipment/25-pdr-gun-self-propelled-sexton)
  gives its Ram basis and overall dimensions.
- **Tiger I.** The [Villers-Bocage guide](https://cdt14.media.tourinsoft.eu/upload/fiche-histo-Villers-Bocage-GB.pdf)
  describes the heavy battalion. The [Tank Museum wheel study](https://tankmuseum.org/article/tiger-wheels)
  documents the later two-disc steel wheels on each of eight arms per side.
  [Vehicle dimensions](https://www.alanhamby.com/technical.html) and
  [hull sections](https://tiger1.info/EN/Hull-dimensions.html) inform the
  6.316 m body, 8.45 m reach and combat tracks.
