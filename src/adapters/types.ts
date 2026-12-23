export interface Fragment {
  type:string; sn:number; level?:number; url:string; start:number; duration:number;
  gap?:boolean; encrypted?:boolean; byteRange?:number[];
}

interface Details {live:boolean; fragments:Fragment[]}
export interface HlsInstance {
  media:HTMLVideoElement;
  latestLevelDetails?:Details;
  levels?:{details?:Details}[];
  loadLevel?:number;
  audioTracks?:{url?:string}[];
  inFlightFragments?:{main?:{state?:string}};
  config:{
    maxBufferLength:number;
    maxMaxBufferLength:number;
    // Loader constructors are supplied by the page and vary by player version.
    fLoader?:new (...args:any[])=>any;
    loader?:new (...args:any[])=>any;
    xhrSetup?:unknown;
    fetchSetup?:unknown;
  };
}
export interface BufferAPI {
  engine:string;
  player:object;
  read():Record<string,number>;
  write(settings:Record<string,number>):void;
}
export interface Detection {
  engine?:string;
  reason?:string;
  hls?:HlsInstance;
  api?:BufferAPI;
  native?:boolean;
}
export interface Transfer {
  key:string; url:string; start:number; duration:number; controller:AbortController; done?:Promise<void>;
}
