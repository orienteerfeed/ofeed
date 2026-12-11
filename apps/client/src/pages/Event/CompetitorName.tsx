interface Competitor {
  firstname: string;
  lastname: string;
}

interface CompetitorNameProps {
  competitor: Competitor;
  /** Show the full name on mobile too (when the table has room for it). */
  fullOnMobile?: boolean;
}

export const getMobileCompetitorName = (competitor: Competitor): string => {
  const firstname = competitor.firstname?.trim() ?? '';
  const lastname = competitor.lastname?.trim() ?? '';

  return lastname.length > 0
    ? `${lastname} ${firstname.charAt(0)}.`
    : firstname;
};

export const CompetitorName = ({
  competitor,
  fullOnMobile = false,
}: CompetitorNameProps) => {
  const firstname = competitor.firstname?.trim() ?? '';
  const lastname = competitor.lastname?.trim() ?? '';
  const hasLastname = lastname.length > 0;

  const fullName = hasLastname ? `${lastname} ${firstname}` : firstname;

  if (fullOnMobile) {
    return (
      <span className="block truncate" title={fullName}>
        {fullName}
      </span>
    );
  }

  return (
    <>
      <span className="block truncate sm:hidden" title={fullName}>
        {getMobileCompetitorName(competitor)}
      </span>
      <span className="hidden truncate sm:block" title={fullName}>
        {fullName}
      </span>
    </>
  );
};
