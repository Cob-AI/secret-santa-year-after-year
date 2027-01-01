// A non-response never counts as approval. Ties cannot pass.
export const voteRules = state => ({ early:'all', full:'all', ...state.voteRules })
export function required(state, ballot, kind) {
  const n=ballot.voters.length
  return voteRules(state)[kind]==='majority' ? Math.floor(n/2)+1 : n
}
export function voteSummary(state, ballot, kind, id) {
  return { votes:ballot.votes.length, required:required(state,ballot,kind),
    myVote:ballot.votes.includes(id), myNo:!!ballot.against?.includes(id) }
}
export function cast(state, ballot, kind, person, approval) {
  const withdrawing = ballot.votes.includes(person)
  const yes=ballot.votes.filter(p=>p!==person)
  const no=(ballot.against??[]).filter(p=>p!==person)
  if(approval)yes.push(person)
  else if(!withdrawing)no.push(person)
  const threshold=required(state,ballot,kind)
  const closed=!yes.length || ballot.voters.length-no.length<threshold
  ballot.votes=closed ? [] : yes
  ballot.against=closed ? [] : no
  return closed ? 'closed' : yes.length>=threshold ? 'passed' : 'pending'
}
