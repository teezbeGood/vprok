import {build,develop,root,universal} from './package.mts';
develop([root],()=>build(universal));
