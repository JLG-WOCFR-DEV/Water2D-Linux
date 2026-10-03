// Importable pure CPU checks. No true Sim3D/GPU qualification; root invokes explicitly.
import {auditAdvection,auditPhysicalGather,auditGrowth,doseF64,quantity,sumF64,M4_LIMITS} from './oracle.mjs';
import {frozenMirrorCases,analyticDoseCases} from './oracle-cases.mjs';
export function cpuOracleReport(){const cases=frozenMirrorCases().map(test=>{
  let actual,passed;if(test.kind==='gather'){actual=auditPhysicalGather(test.before,test.after);passed=actual.ok===test.expectedOk;
    if(test.quantityUnchanged)passed=passed&&quantity(test.before)===quantity(test.after);
    if(test.expectedOk)passed=passed&&actual.nontrivial;
  }else if(test.kind==='growth'){actual=auditGrowth(test.before,test.after);passed=actual.ok===test.expectedOk;
  }else if(test.kind==='advection'){actual=auditAdvection(test.before,test.after);passed=actual.exactSurvivorConcentration&&Math.abs(actual.residual)<=M4_LIMITS.balanceRelative*Math.max(1,Math.abs(actual.oldQ)+actual.emittedQ+actual.removedQ);
  }else{actual=doseF64(test.before,test.command);passed=actual.changes.every(v=>v.accepted>=0&&v.afterF64<=1)&&actual.acceptedQ>0;}
  return{name:test.name,kind:test.kind,passed,actual};
});for(const test of analyticDoseCases()){const actual=doseF64([test.record],test.command),change=actual.changes[0];
  cases.push({name:'analytic-sphere-'+test.name,kind:'analytic-injection',passed:Math.abs(change.afterF64-test.expectedAfter)<=1e-12&&Math.abs(actual.acceptedQ-test.expectedAccepted)<=1e-12,
    actual,expected:{after:test.expectedAfter,acceptedQ:test.expectedAccepted},f64OracleTolerance:1e-12});}
  const cancellation=sumF64([1e16,1,-1e16]);return{scope:'independent CPU mirror and hand-derived analytic sphere fixtures only; no product/GPU/runtime qualification',limits:M4_LIMITS,
    ok:cases.every(c=>c.passed)&&cancellation===1,compensatedCancellation:cancellation,cases};}
