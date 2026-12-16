export default function Home() {
  return <main style={{fontFamily:'Arial, sans-serif',maxWidth:900,margin:'12vh auto',padding:32,color:'#10213a'}}>
    <p style={{color:'#2364f5',fontWeight:700,letterSpacing:2}}>CAMPUSPASS</p>
    <h1 style={{fontSize:52,marginBottom:12}}>Your campus.<br/>Your next big moment.</h1>
    <p style={{fontSize:18,color:'#58677a'}}>The foundation is ready. Event discovery, booking and digital entry are coming in the next build phases.</p>
    <a href="/api/health" style={{color:'#2364f5'}}>API health endpoint →</a>
  </main>;
}
