export type ExampleAddress = {
  /** What to look at in the result. */
  label: string;
  /** Street address shown on the button; the label says where it is. */
  street: string;
  /** Sent to the geocoder. */
  address: string;
};

// Real addresses the Census geocoder matches, each close to a different kind of site: a home in Data Center Alley,
// whose nearest site has Virginia permit data; Abilene City Hall, near Stargate, whose location is only approximate;
// and Phoenix City Hall, near a site with an exact location.
export const EXAMPLE_ADDRESSES: readonly ExampleAddress[] = [
  { label: "Ashburn, VA", street: "20686 Tally Ho Ct", address: "20686 Tally Ho Ct, Ashburn, VA 20147" },
  { label: "Abilene, TX", street: "555 Walnut St", address: "555 Walnut St, Abilene, TX 79601" },
  { label: "Phoenix, AZ", street: "200 W Washington St", address: "200 W Washington St, Phoenix, AZ 85003" },
];
